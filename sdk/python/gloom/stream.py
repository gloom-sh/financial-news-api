"""WebSocket news stream with reconnect and restart handoff."""

from __future__ import annotations

import asyncio
import inspect
import json
import logging
import random
from collections import OrderedDict
from typing import Any, AsyncIterator, Callable

from .errors import GloomApiError
from .types import NewsEvent

DEFAULT_STREAM_URL = "wss://api.gloom.sh/v1/datasets/stream"

# Close codes that a retry cannot fix: bad key, no access, disabled.
_FATAL_CLOSE = {4001, 4002, 4003}
# The server sends a heartbeat every 15 seconds.
_SILENCE_SECONDS = 45.0
_MAX_BACKOFF = 30.0
_DEDUPE_SIZE = 1000

log = logging.getLogger("gloom")


class _Connection:
    def __init__(self) -> None:
        self.socket: Any = None
        self.task: asyncio.Task | None = None
        self.retired = False


async def stream_news(
    url: str,
    api_key: str,
    *,
    tickers: str | list[str] | None = None,
    breaking_only: bool | None = None,
    min_importance: int | None = None,
    events: str | list[str] | None = None,
    flash: bool | None = None,
    on_error: Callable[[Exception], None] | None = None,
    on_status: Callable[[str], None] | None = None,
    connect: Any = None,
) -> AsyncIterator[NewsEvent]:
    """Yields {"event", "story", "at"} until cancelled or closed with aclose()."""
    if connect is None:
        try:
            from websockets.asyncio.client import connect
        except ImportError as error:
            raise ImportError('Streaming needs: pip install "gloom-data[stream]"') from error

    news: dict[str, Any] = {}
    if tickers:
        news["tickers"] = tickers.split(",") if isinstance(tickers, str) else list(tickers)
    if breaking_only is not None:
        news["breakingOnly"] = breaking_only
    if min_importance is not None:
        news["minImportance"] = min_importance
    if events:
        news["events"] = events.split(",") if isinstance(events, str) else list(events)
    if flash is not None:
        news["flash"] = flash
    subscribe = json.dumps({"type": "subscribe", "news": news})

    queue: asyncio.Queue[tuple[_Connection, str, Any]] = asyncio.Queue()
    connections: set[_Connection] = set()
    closing: set[asyncio.Task] = set()
    seen: OrderedDict[tuple, None] = OrderedDict()

    async def read(connection: _Connection, delay: float) -> None:
        if delay:
            await asyncio.sleep(delay)
        try:
            socket = connect(url, additional_headers={"Authorization": f"Bearer {api_key}"})
            if inspect.isawaitable(socket):
                socket = await socket
            connection.socket = socket
            while True:
                raw = await asyncio.wait_for(socket.recv(), _SILENCE_SECONDS)
                queue.put_nowait((connection, "frame", raw))
        except asyncio.CancelledError:
            raise
        except Exception as error:  # every transport failure leads to a reconnect
            queue.put_nowait((connection, "dropped", error))

    def open_connection(delay: float = 0) -> _Connection:
        connection = _Connection()
        connection.task = asyncio.create_task(read(connection, delay))
        connections.add(connection)
        return connection

    def retire(connection: _Connection) -> None:
        if connection.retired:
            return
        connection.retired = True
        connections.discard(connection)
        if connection.task:
            connection.task.cancel()
        if connection.socket is not None:
            task = asyncio.ensure_future(connection.socket.close())
            closing.add(task)
            task.add_done_callback(closing.discard)

    def status(value: str) -> None:
        if on_status:
            on_status(value)

    def report(error: Exception) -> None:
        if on_error:
            on_error(error)
        else:
            log.warning("gloom stream: %s", error)

    current = open_connection()
    delay = 1.0
    retry_after = 0.0
    try:
        while True:
            connection, kind, payload = await queue.get()
            if connection.retired:
                continue

            if kind == "dropped":
                retire(connection)
                # A replaced stream closing is expected; only the current one reconnects.
                if connection is not current:
                    continue
                received = getattr(payload, "rcvd", None)
                code = getattr(received, "code", None)
                if code in _FATAL_CLOSE:
                    reason = getattr(received, "reason", "") or f"close_{code}"
                    raise GloomApiError(
                        f"The stream refused this key (close {code}, {reason}).", code=reason
                    )
                if code is None:
                    report(payload)
                status("reconnecting")
                if code == 1012:
                    wait, delay = random.random(), 1.0
                else:
                    wait = max(retry_after, delay * random.uniform(0.5, 1))
                    delay = min(delay * 2, _MAX_BACKOFF)
                retry_after = 0.0
                current = open_connection(wait)
                continue

            try:
                frame = json.loads(payload)
                frame_type = frame.get("type")
            except (ValueError, AttributeError):
                continue

            if frame_type == "ready":
                status("ready")
                try:
                    await connection.socket.send(subscribe)
                except Exception as error:
                    queue.put_nowait((connection, "dropped", error))
            elif frame_type == "subscribed":
                delay, retry_after = 1.0, 0.0
                status("subscribed")
                # The replacement answers: the restarting stream can go.
                for other in list(connections):
                    if other is not connection:
                        retire(other)
            elif frame_type == "restarting":
                if connection is current:
                    status("restarting")
                    current = open_connection()
            elif frame_type == "error":
                retry_after = float(frame.get("retryAfter") or 0)
                report(
                    GloomApiError(
                        frame.get("message") or "The stream reported an error.",
                        code=frame.get("code") or "stream_error",
                        retry_after=retry_after or None,
                    )
                )
            elif frame_type == "news":
                story = frame.get("story") or {}
                if not story.get("id"):
                    continue
                event = frame.get("event") if frame.get("event") in ("updated", "flash") else "created"
                breaking = story.get("breaking") or {}
                # Old and new sockets overlap during a restart.
                key = (
                    event,
                    story["id"],
                    story.get("version"),
                    (story.get("event") or {}).get("type"),
                    story.get("headline"),
                    story.get("lastSeenAt"),
                    story.get("sourceCount"),
                    story.get("variantCount"),
                    breaking.get("active"),
                    breaking.get("confirmedAt"),
                )
                if key in seen:
                    continue
                seen[key] = None
                if len(seen) > _DEDUPE_SIZE:
                    seen.popitem(last=False)
                yield {"event": event, "story": story, "at": frame.get("at")}
    finally:
        for connection in list(connections):
            retire(connection)
        if closing:
            await asyncio.gather(*closing, return_exceptions=True)
