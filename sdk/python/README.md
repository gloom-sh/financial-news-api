# gloom-data

Python client for the [Gloom financial news API](https://gloom.sh/news). Import name `gloom`. Python 3.10+.

```bash
pip install "gloom-data[stream,pandas]"
export GLOOM_API_KEY=gds_...
```

```python
from gloom import GloomClient

with GloomClient() as client:
    page = client.news.list(tickers=["NVDA"], limit=10)
    for story in page["data"]:
        print(story["sourceCount"], story["headline"])
    frame = client.news.to_dataframe(page["data"])
```

```python
import asyncio
from gloom import AsyncGloomClient

async def main():
    async with AsyncGloomClient() as client:
        async for event in client.news.stream(tickers=["NVDA", "AAPL"], breaking_only=True):
            print(event["event"], event["story"]["headline"])

asyncio.run(main())
```

| Call | Request |
| --- | --- |
| `news.list(**params)` | `GET /v1/stories` |
| `news.iter(max_items=None, **params)` | every page, following `meta.page.nextCursor` |
| `news.get(story_id)` | `GET /v1/stories/{id}` |
| `news.changes(since, **params)` | `GET /v1/stories/changes`: every version of a story as it was served |
| `news.iter_changes(since, **params)` | every version until the newest, following `meta.cursor` |
| `news.sources()`, `news.facets()` | filter values |
| `news.stream(**options)` | `wss://api.gloom.sh/v1/datasets/stream` |
| `news.to_dataframe(stories)` | one row per story (`[pandas]` extra) |
| `filings.events(**params)` | `GET /v1/filing-events` |
| `market.quotes(symbols)` | `GET /v1/market/quotes` |
| `request(path, params)` | any `GET` route |

Filters are snake_case (`ticker_tier`, `min_importance`). `news.stream(flash=True)` also yields company releases and filings as they land, before their stories, with `event["event"] == "flash"`. Responses are the API's JSON as dicts, `{"data": ..., "meta": ...}`, with type hints in `gloom.types`. Errors raise `GloomApiError` (`status`, `code`, `reason_code`, `candidates`).

`news.iter` costs one call per page. Pass `max_items` to stop early. To stop a stream early, wrap it in `contextlib.aclosing`.
