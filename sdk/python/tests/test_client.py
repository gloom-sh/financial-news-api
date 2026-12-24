"""Run: python3 -m unittest discover -s sdk/python/tests (no installs needed)."""

import asyncio
import json
import sys
import types
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from gloom import AsyncGloomClient, GloomApiError, GloomClient, story_to_row  # noqa: E402


def story(story_id, **extra):
    return {"id": story_id, "lastSeenAt": "2026-12-01T00:00:00Z", **extra}


class Response:
    def __init__(self, body, status=200, headers=None):
        self.status_code = status
        self.headers = headers or {}
        self._body = body

    def json(self):
        if isinstance(self._body, str):
            raise ValueError("not json")
        return self._body


class Http:
    def __init__(self, respond):
        self.respond = respond
        self.calls = []

    def get(self, url, *, params, headers, timeout):
        self.calls.append((url, params, headers))
        return self.respond(url, params)


class AsyncHttp(Http):
    async def get(self, url, **kwargs):
        return super().get(url, **kwargs)


def pages(url, params):
    if params.get("cursor") == "p2":
        return Response({"data": [story("c")], "meta": {"page": {"nextCursor": None}}})
    return Response({"data": [story("a"), story("b")], "meta": {"page": {"nextCursor": "p2"}}})


class RestTests(unittest.TestCase):
    def test_list_sends_key_and_camel_case_filters(self):
        http = Http(pages)
        client = GloomClient("gds_test", http_client=http)
        client.news.list(
            tickers=["NVDA", "AAPL"], ticker_tier="primary", min_importance=70, breaking=True, query=None
        )
        url, params, headers = http.calls[0]
        self.assertEqual(url, "https://api.gloom.sh/v1/stories")
        self.assertEqual(
            params,
            {"tickers": "NVDA,AAPL", "tickerTier": "primary", "minImportance": "70", "breaking": "true"},
        )
        self.assertEqual(headers["Authorization"], "Bearer gds_test")

    def test_datetimes_are_sent_as_utc_z(self):
        http = Http(pages)
        since = datetime(2026, 12, 1, 8, 30, 0, 5000, tzinfo=timezone(timedelta(hours=8)))
        GloomClient("gds_test", http_client=http).news.list(since=since)
        self.assertEqual(http.calls[0][1], {"since": "2026-12-01T00:30:00Z"})

    def test_iter_changes_follows_the_cursor_to_the_newest_version(self):
        def respond(url, params):
            cursor = int(params.get("cursor", 0))
            data = [{"id": str(cursor + 1)}] if cursor < 2 else []
            return Response({"data": data, "meta": {"cursor": str(min(cursor + 1, 2))}})

        http = Http(respond)
        client = GloomClient("gds_test", http_client=http)
        changes = client.news.iter_changes("2026-12-24T00:00:00Z", events="mna_announced")
        self.assertEqual([change["id"] for change in changes], ["1", "2"])
        self.assertEqual(http.calls[0][0], "https://api.gloom.sh/v1/stories/changes")

    def test_iter_follows_cursor_and_respects_max_items(self):
        client = GloomClient("gds_test", http_client=Http(pages))
        self.assertEqual([s["id"] for s in client.news.iter()], ["a", "b", "c"])
        http = Http(pages)
        client = GloomClient("gds_test", http_client=http)
        self.assertEqual([s["id"] for s in client.news.iter(max_items=2)], ["a", "b"])
        self.assertEqual(len(http.calls), 1)

    def test_routes(self):
        http = Http(lambda url, params: Response({"data": [], "meta": {}}))
        client = GloomClient("gds_test", http_client=http)
        client.news.get("a/b")
        client.news.sources()
        client.news.facets()
        client.filings.events(symbols="AAPL")
        client.market.quotes(["AAPL", "NVDA"])
        client.request("/v1/filings")
        base = "https://api.gloom.sh/v1"
        self.assertEqual(
            [call[0].removeprefix(base) for call in http.calls],
            ["/stories/a%2Fb", "/stories/sources", "/stories/facets", "/filing-events", "/market/quotes", "/filings"],
        )

    def test_errors(self):
        body = {
            "error": {
                "code": "invalid_params",
                "message": "SAN is ambiguous.",
                "reasonCode": "AMBIGUOUS_TICKER",
                "candidates": ["SAN:BME", "SAN:EPA"],
            }
        }
        client = GloomClient("gds_test", http_client=Http(lambda *_: Response(body, 400)))
        with self.assertRaises(GloomApiError) as caught:
            client.news.list(tickers="SAN")
        error = caught.exception
        self.assertEqual(
            (error.status, error.code, error.reason_code, error.candidates),
            (400, "invalid_params", "AMBIGUOUS_TICKER", ["SAN:BME", "SAN:EPA"]),
        )
        client = GloomClient("gds_test", http_client=Http(lambda *_: Response("bad gateway", 502)))
        with self.assertRaises(GloomApiError) as caught:
            client.news.list()
        self.assertEqual(caught.exception.status, 502)

    def test_missing_key(self):
        with mock.patch.dict("os.environ", {}, clear=True), self.assertRaises(GloomApiError):
            GloomClient(http_client=Http(pages))

    def test_row_and_dataframe(self):
        item = story(
            "a",
            scores={"importance": 82},
            breaking={"active": True},
            sourceCount=3,
            tickerLinks=[
                {"canonicalTicker": "TSM:NYSE", "displayTier": "related"},
                {"canonicalTicker": "NVDA:NASDAQ", "displayTier": "primary"},
            ],
        )
        row = story_to_row(item)
        self.assertEqual(
            (row["primary_ticker"], row["importance"], row["breaking"], row["source_count"]),
            ("NVDA:NASDAQ", 82, True, 3),
        )
        pandas = types.ModuleType("pandas")
        pandas.DataFrame = lambda rows, columns: {
            name: [r[name] for r in rows] for name in columns
        }
        pandas.to_datetime = lambda values, utc: values
        with mock.patch.dict(sys.modules, {"pandas": pandas}):
            frame = GloomClient("gds_test", http_client=Http(pages)).news.to_dataframe({"data": [item]})
        self.assertEqual(frame["primary_ticker"], ["NVDA:NASDAQ"])


class Closed(Exception):
    def __init__(self, code, reason=""):
        super().__init__(reason)
        self.rcvd = types.SimpleNamespace(code=code, reason=reason)


class Socket:
    def __init__(self):
        self.inbox = asyncio.Queue()
        self.sent = []
        self.closed = False

    async def recv(self):
        item = await self.inbox.get()
        if isinstance(item, Exception):
            raise item
        return item

    async def send(self, data):
        self.sent.append(json.loads(data))

    async def close(self):
        self.closed = True

    def frame(self, **frame):
        self.inbox.put_nowait(json.dumps(frame))


def news(story_id):
    return {"type": "news", "event": "created", "story": story(story_id), "at": "2026-12-01T00:00:01Z"}


class AsyncTests(unittest.IsolatedAsyncioTestCase):
    async def test_async_list_and_iter(self):
        client = AsyncGloomClient("gds_test", http_client=AsyncHttp(pages))
        self.assertEqual(len((await client.news.list())["data"]), 2)
        self.assertEqual([s["id"] async for s in client.news.iter()], ["a", "b", "c"])

    def client(self, scripts):
        """Each script runs on one connection, in order, and may see earlier sockets."""
        sockets, headers = [], []

        async def connect(url, additional_headers):
            socket = Socket()
            sockets.append(socket)
            headers.append(additional_headers)
            scripts[len(sockets) - 1](socket, sockets)
            return socket

        client = AsyncGloomClient("gds_test", http_client=AsyncHttp(pages), connect=connect)
        return client, sockets, headers

    async def take(self, stream, count):
        ids = []
        async with asyncio.timeout(5) if hasattr(asyncio, "timeout") else _NoTimeout():
            async for event in stream:
                ids.append(event["story"]["id"])
                if len(ids) == count:
                    break
        await stream.aclose()
        return ids

    async def test_subscribe_receive_and_restart_handoff(self):
        def first(socket, sockets):
            socket.frame(type="ready")
            socket.frame(type="subscribed")
            socket.frame(type="restarting", closeAt=0)
            socket.frame(**news("a"))

        def second(socket, sockets):
            self.assertFalse(sockets[0].closed)
            socket.frame(type="ready")
            socket.frame(type="subscribed")
            for story_id in ("a", "b", "c"):
                socket.frame(**news(story_id))
            # A revision that adds no source is still an update; the same frame twice is one.
            for version in (1, 2, 2):
                frame = news("c")
                frame["event"] = "updated"
                frame["story"] = {**frame["story"], "version": version}
                socket.frame(**frame)
            socket.frame(**{**news("f"), "event": "flash"})

        client, sockets, headers = self.client([first, second])
        stream = client.news.stream(
            tickers=["NVDA"], breaking_only=True, events="guidance_raised", flash=True
        )
        self.assertEqual(await self.take(stream, 6), ["a", "b", "c", "c", "c", "f"])
        self.assertEqual(headers[0], {"Authorization": "Bearer gds_test"})
        self.assertEqual(
            sockets[0].sent,
            [
                {
                    "type": "subscribe",
                    "news": {
                        "tickers": ["NVDA"],
                        "breakingOnly": True,
                        "events": ["guidance_raised"],
                        "flash": True,
                    },
                }
            ],
        )
        self.assertEqual(sockets[1].sent, sockets[0].sent)
        self.assertTrue(all(socket.closed for socket in sockets))

    async def test_reconnects_after_drop(self):
        def first(socket, sockets):
            socket.inbox.put_nowait(Closed(1012))

        def second(socket, sockets):
            socket.frame(type="ready")
            socket.frame(**news("a"))

        client, sockets, _ = self.client([first, second])
        self.assertEqual(await self.take(client.news.stream(), 1), ["a"])
        self.assertEqual(len(sockets), 2)

    async def test_error_frames_and_refused_key(self):
        def first(socket, sockets):
            socket.frame(type="error", code="symbol_invalid", message="Unknown symbol.")
            socket.inbox.put_nowait(Closed(4001, "invalid_key"))

        client, sockets, _ = self.client([first])
        errors = []
        with self.assertRaises(GloomApiError) as caught:
            await self.take(client.news.stream(on_error=errors.append), 1)
        self.assertEqual(caught.exception.code, "invalid_key")
        self.assertEqual(errors[0].code, "symbol_invalid")
        self.assertEqual(len(sockets), 1)


class _NoTimeout:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False


if __name__ == "__main__":
    unittest.main()
