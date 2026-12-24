from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any, AsyncIterator, Iterable, Iterator
from urllib.parse import quote

from .errors import GloomApiError, error_from_body
from .stream import DEFAULT_STREAM_URL, stream_news
from .types import ApiResponse, NewsEvent, Story, StoryChange

DEFAULT_BASE_URL = "https://api.gloom.sh/v1"

_CAMEL = {
    "ticker_tier": "tickerTier",
    "ticker_relations": "tickerRelations",
    "min_importance": "minImportance",
    "min_urgency": "minUrgency",
    "exclude_sources": "excludeSources",
}


def _query(params: dict[str, Any]) -> dict[str, str]:
    query: dict[str, str] = {}
    for name, value in params.items():
        if value is None:
            continue
        key = _CAMEL.get(name, name)
        if isinstance(value, bool):
            query[key] = "true" if value else "false"
        elif isinstance(value, datetime):
            # The API takes UTC with a Z suffix. Naive values are read as local time.
            query[key] = value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        elif isinstance(value, (list, tuple, set)):
            if value:
                query[key] = ",".join(str(item) for item in value)
        else:
            query[key] = str(value)
    return query


class _Base:
    def __init__(self, api_key: str | None, base_url: str, stream_url: str, timeout: float) -> None:
        key = api_key or os.environ.get("GLOOM_API_KEY")
        if not key:
            raise GloomApiError(
                "Set GLOOM_API_KEY or pass api_key. Keys: https://gloom.sh/datasets/console",
                code="missing_key",
            )
        self._api_key = key
        self._base_url = base_url.rstrip("/")
        self._stream_url = stream_url
        self._timeout = timeout

    def _request_args(self, path: str, params: dict[str, Any] | None) -> tuple[str, dict[str, Any]]:
        path = path.lstrip("/")
        if path.startswith("v1/"):
            path = path[3:]
        return f"{self._base_url}/{path}", {
            "params": _query(params or {}),
            "headers": {"Authorization": f"Bearer {self._api_key}", "Accept": "application/json"},
            "timeout": self._timeout,
        }

    @staticmethod
    def _parse(response: Any) -> ApiResponse:
        try:
            body = response.json()
        except ValueError:
            body = None
        if response.status_code >= 400:
            raise error_from_body(response.status_code, body, response.headers.get("retry-after"))
        if body is None:
            raise GloomApiError(
                "The response was not JSON.", status=response.status_code, code="invalid_response"
            )
        return body

    def _stream(self, connect: Any, options: dict[str, Any]) -> AsyncIterator[NewsEvent]:
        return stream_news(self._stream_url, self._api_key, connect=connect, **options)


def _next_cursor(page: ApiResponse) -> str | None:
    return ((page.get("meta") or {}).get("page") or {}).get("nextCursor")


# Sync client


class _News:
    def __init__(self, client: "GloomClient") -> None:
        self._client = client

    def list(self, **params: Any) -> ApiResponse:
        """GET /v1/stories."""
        return self._client.request("/stories", params)

    def iter(self, *, max_items: int | None = None, **params: Any) -> Iterator[Story]:
        """Stories across pages. Each page is one billed call."""
        cursor = params.pop("cursor", None)
        seen: set[str] = set()
        count = 0
        while max_items is None or count < max_items:
            page = self.list(cursor=cursor, **params)
            for story in page["data"]:
                yield story
                count += 1
                if max_items is not None and count >= max_items:
                    return
            cursor = _next_cursor(page)
            if not cursor or cursor in seen:
                return
            seen.add(cursor)

    def get(self, story_id: str) -> ApiResponse:
        return self._client.request(f"/stories/{quote(story_id, safe='')}")

    def changes(self, since: str | datetime, **params: Any) -> ApiResponse:
        """GET /v1/stories/changes: every version of a story as it was served."""
        return self._client.request("/stories/changes", {"since": since, **params})

    def iter_changes(self, since: str | datetime, **params: Any) -> Iterator[StoryChange]:
        """Versions until the newest one. Each page is one billed call."""
        cursor = params.pop("cursor", None)
        while True:
            page = self.changes(since, cursor=cursor, **params)
            yield from page["data"]
            following = (page.get("meta") or {}).get("cursor")
            if not following or following == cursor or not page["data"]:
                return
            cursor = following

    def sources(self) -> ApiResponse:
        return self._client.request("/stories/sources")

    def facets(self) -> ApiResponse:
        return self._client.request("/stories/facets")

    def stream(self, **options: Any) -> AsyncIterator[NewsEvent]:
        """async for event in client.news.stream(tickers=[...], breaking_only=True)."""
        return self._client._stream(self._client._connect, options)

    def to_dataframe(self, stories: Iterable[Story]) -> Any:
        return to_dataframe(stories)


class _Filings:
    def __init__(self, client: Any) -> None:
        self._client = client

    def events(self, **params: Any) -> Any:
        """GET /v1/filing-events. Await the result on AsyncGloomClient."""
        return self._client.request("/filing-events", params)


class _Market:
    def __init__(self, client: Any) -> None:
        self._client = client

    def quotes(self, symbols: str | list[str], **params: Any) -> Any:
        """GET /v1/market/quotes. Await the result on AsyncGloomClient."""
        return self._client.request("/market/quotes", {"symbols": symbols, **params})


class GloomClient(_Base):
    def __init__(
        self,
        api_key: str | None = None,
        *,
        base_url: str = DEFAULT_BASE_URL,
        stream_url: str = DEFAULT_STREAM_URL,
        timeout: float = 30.0,
        http_client: Any = None,
        connect: Any = None,
    ) -> None:
        super().__init__(api_key, base_url, stream_url, timeout)
        self._owns_http = http_client is None
        if http_client is None:
            import httpx

            http_client = httpx.Client()
        self._http = http_client
        self._connect = connect
        self.news = _News(self)
        self.filings = _Filings(self)
        self.market = _Market(self)

    def request(self, path: str, params: dict[str, Any] | None = None) -> ApiResponse:
        """Any GET route on any Gloom Data band."""
        url, kwargs = self._request_args(path, params)
        return self._parse(self._http.get(url, **kwargs))

    def close(self) -> None:
        if self._owns_http:
            self._http.close()

    def __enter__(self) -> "GloomClient":
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()


# Async client


class _AsyncNews:
    def __init__(self, client: "AsyncGloomClient") -> None:
        self._client = client

    async def list(self, **params: Any) -> ApiResponse:
        return await self._client.request("/stories", params)

    async def iter(self, *, max_items: int | None = None, **params: Any) -> AsyncIterator[Story]:
        cursor = params.pop("cursor", None)
        seen: set[str] = set()
        count = 0
        while max_items is None or count < max_items:
            page = await self.list(cursor=cursor, **params)
            for story in page["data"]:
                yield story
                count += 1
                if max_items is not None and count >= max_items:
                    return
            cursor = _next_cursor(page)
            if not cursor or cursor in seen:
                return
            seen.add(cursor)

    async def get(self, story_id: str) -> ApiResponse:
        return await self._client.request(f"/stories/{quote(story_id, safe='')}")

    async def changes(self, since: str | datetime, **params: Any) -> ApiResponse:
        """GET /v1/stories/changes: every version of a story as it was served."""
        return await self._client.request("/stories/changes", {"since": since, **params})

    async def iter_changes(self, since: str | datetime, **params: Any) -> AsyncIterator[StoryChange]:
        """Versions until the newest one. Each page is one billed call."""
        cursor = params.pop("cursor", None)
        while True:
            page = await self.changes(since, cursor=cursor, **params)
            for change in page["data"]:
                yield change
            following = (page.get("meta") or {}).get("cursor")
            if not following or following == cursor or not page["data"]:
                return
            cursor = following

    async def sources(self) -> ApiResponse:
        return await self._client.request("/stories/sources")

    async def facets(self) -> ApiResponse:
        return await self._client.request("/stories/facets")

    def stream(self, **options: Any) -> AsyncIterator[NewsEvent]:
        return self._client._stream(self._client._connect, options)

    def to_dataframe(self, stories: Iterable[Story]) -> Any:
        return to_dataframe(stories)


class AsyncGloomClient(_Base):
    def __init__(
        self,
        api_key: str | None = None,
        *,
        base_url: str = DEFAULT_BASE_URL,
        stream_url: str = DEFAULT_STREAM_URL,
        timeout: float = 30.0,
        http_client: Any = None,
        connect: Any = None,
    ) -> None:
        super().__init__(api_key, base_url, stream_url, timeout)
        self._owns_http = http_client is None
        if http_client is None:
            import httpx

            http_client = httpx.AsyncClient()
        self._http = http_client
        self._connect = connect
        self.news = _AsyncNews(self)
        self.filings = _Filings(self)
        self.market = _Market(self)

    async def request(self, path: str, params: dict[str, Any] | None = None) -> ApiResponse:
        url, kwargs = self._request_args(path, params)
        return self._parse(await self._http.get(url, **kwargs))

    async def close(self) -> None:
        if self._owns_http:
            await self._http.aclose()

    async def __aenter__(self) -> "AsyncGloomClient":
        return self

    async def __aexit__(self, *exc: object) -> None:
        await self.close()


# DataFrame


def story_to_row(story: Story) -> dict[str, Any]:
    """One flat row per story."""
    links = story.get("tickerLinks") or []
    primary = next((link for link in links if link.get("displayTier") == "primary"), None)
    scores = story.get("scores") or {}
    return {
        "id": story.get("id"),
        "last_published_at": story.get("lastPublishedAt"),
        "headline": story.get("headline"),
        "primary_ticker": primary.get("canonicalTicker") if primary else None,
        "event": (story.get("event") or {}).get("type"),
        "importance": scores.get("importance"),
        "breaking": bool((story.get("breaking") or {}).get("active")),
        "source_count": story.get("sourceCount"),
        "sentiment": story.get("sentiment"),
        "publisher": story.get("primaryPublisher"),
        "url": story.get("primaryUrl"),
    }


def to_dataframe(stories: Iterable[Story] | ApiResponse) -> Any:
    """Accepts stories or a whole list response. Needs gloom-data[pandas]."""
    try:
        import pandas
    except ImportError as error:
        raise ImportError('Install pandas with: pip install "gloom-data[pandas]"') from error
    if isinstance(stories, dict):
        stories = stories["data"]
    rows = [story_to_row(story) for story in stories]
    columns = list(story_to_row({}))
    frame = pandas.DataFrame(rows, columns=columns)
    frame["last_published_at"] = pandas.to_datetime(frame["last_published_at"], utc=True)
    return frame
