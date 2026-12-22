# Financial News API: real-time stock news over REST and WebSocket

Gloom's news API returns one record per event, linked to tickers, with source counts and publisher links. This repository holds the TypeScript and Python SDKs, starter kits and an open benchmark.

`https://api.gloom.sh/v1` · `wss://api.gloom.sh/v1/datasets/stream` · [Product](https://gloom.sh/news) · [Pricing](https://gloom.sh/datasets/pricing) · [Keys](https://gloom.sh/datasets/console)

## Quickstart

Create a key in the [console](https://gloom.sh/datasets/console). The free sandbox needs no card. Send the key as `Authorization: Bearer gds_...` or `x-api-key: gds_...`.

```bash
export GLOOM_API_KEY=gds_...
```

### curl

```bash
curl -s "https://api.gloom.sh/v1/stories?tickers=NVDA&tickerTier=primary&limit=5" \
  -H "Authorization: Bearer $GLOOM_API_KEY"
```

### TypeScript

```bash
# Install directly from GitHub today (or once published: npm install @gloom/sdk)
git clone https://github.com/gloom-sh/financial-news-api.git
cd financial-news-api && bun install
```

```ts
import { GloomClient } from "@gloom/sdk"

const gloom = new GloomClient()

const { data } = await gloom.news.list({ tickers: ["NVDA"], limit: 5 })
for (const story of data) console.log(story.sourceCount, story.headline, story.primaryUrl)

for await (const story of gloom.news.iterate({ tickers: "AAPL", maxItems: 200 })) {
  console.log(story.lastPublishedAt, story.headline)
}
```

### Python

```bash
pip install "gloom-data[stream,pandas] @ git+https://github.com/gloom-sh/financial-news-api.git#subdirectory=sdk/python"
```

```python
from gloom import GloomClient

client = GloomClient()
page = client.news.list(tickers=["NVDA"], limit=5)
for story in page["data"]:
    print(story["sourceCount"], story["headline"], story["primaryUrl"])

frame = client.news.to_dataframe(page["data"])
```

### WebSocket

```python
import asyncio
from gloom import AsyncGloomClient

async def main():
    async with AsyncGloomClient() as client:
        async for event in client.news.stream(tickers=["NVDA", "AAPL"], breaking_only=True):
            print(event["event"], event["story"]["headline"])

asyncio.run(main())
```

```ts
for await (const { event, story } of gloom.news.stream({ tickers: ["NVDA", "AAPL"], breakingOnly: true })) {
  console.log(event, story.headline)
}
```

On the wire: wait for `{"type": "ready"}`, then send one message.

```json
{"type": "subscribe", "news": {"tickers": ["NVDA"], "breakingOnly": true, "minImportance": 60}}
```

Stories arrive as `{"type": "news", "event": "created" | "updated", "story": {...}, "at": "..."}`. On `{"type": "restarting", "closeAt": ...}`, open a replacement before `closeAt`. Both SDKs do this and reconnect after drops. Connect from a server: browsers cannot set the key header. See [streaming docs](https://gloom.sh/datasets/docs/streaming).

## Response

`GET /v1/stories` answers `{"data": [...], "meta": {...}}`. Page with `meta.page.nextCursor`.

One row from the public sample (`GET /v1/datasets/news/sample`, no key, 12 hours delayed), trimmed:

```json
{
  "id": "99b760c6-b264-4439-afae-c0f6cf7669f1",
  "headline": "Innovent Biologics acquires Puhe Biopharma to expand small-molecule R&D",
  "summary": "Innovent Biologics said it will acquire all of Suzhou Puhe Biopharma for RMB1.5 billion in cash and potential out-licensing-linked payments.",
  "topics": ["mna"],
  "sentiment": "neutral",
  "sectors": ["health_care"],
  "lastPublishedAt": "2026-12-21T00:00:00.000Z",
  "primaryUrl": "https://www1.hkexnews.hk/listedco/listconews/sehk/2026/1221/2026122100117.pdf",
  "primaryPublisher": "HKEXnews",
  "publishers": ["PR Newswire", "HKEXnews"],
  "sourceCount": 2,
  "variantCount": 2,
  "scores": { "importance": 69, "urgency": 86, "marketImpact": 42, "novelty": 94, "confidence": 96 },
  "breaking": { "active": false, "provisional": false, "kind": null, "reason": null },
  "tickerLinks": [
    {
      "symbol": "1801",
      "exchange": "XHKG",
      "canonicalTicker": "1801:XHKG",
      "relationType": "direct",
      "displayTier": "primary",
      "confidence": 0.99
    }
  ]
}
```

A story with several concrete facts adds `keyFacts`, and a breaking story fills `breaking`. Illustrative values for a fictional company:

```json
{
  "keyFacts": ["Example Corp agreed to be bought for $40 a share in cash", "Closing is expected in the third quarter"],
  "breaking": {
    "active": true,
    "provisional": true,
    "kind": "mna",
    "reason": "Agreed cash takeover of a listed company",
    "confidence": 0.9,
    "firstDetectedAt": "2026-01-02T14:31:00.000Z",
    "confirmedAt": null
  }
}
```

| Field | Meaning |
| --- | --- |
| `sourceCount`, `variantCount` | Sources reporting the event, reports merged into it |
| `keyFacts` | Factual bullet points |
| `tickerLinks[].relationType` | `direct`, `parent`, `brand`, `counterparty`, `regulatory` or `competitor` |
| `tickerLinks[].displayTier` | `primary` or `related` |
| `scores` | `importance`, `urgency`, `marketImpact`, `novelty`, `confidence` |
| `breaking` | State, `kind`, `reason`, `confidence`, detection and confirmation times |

## Filters

`feed`, `tickers`, `tickerTier`, `tickerRelations`, `topics`, `sectors`, `sentiment`, `minImportance`, `minUrgency`, `breaking`, `since`, `until`, `query`, `limit` (1 to 100), `cursor`. Qualify ambiguous symbols with an exchange (`7203:XTKS`). Python uses snake_case names.

## Pricing

| Plan | Price | Keys | Credits per month | `/v1/stories` list calls | WebSocket | Use |
| --- | --- | --- | --- | --- | --- | --- |
| Free sandbox | $0, no card | 1 | 100 per day | 100 per day | 1 stream | Real-time news on `AAPL, MSFT, NVDA, AMZN, GOOGL, META, TSLA, AMD, NFLX, JPM` |
| News Personal | $99/mo ($990/yr) | 1 | 150,000 | 75,000 | Yes | All tickers, real time |
| News Company | $299/mo ($2,990/yr) | 20 | 1,000,000 | 500,000 | Yes | Internal business use |
| News Display (self-serve) | $499/mo ($4,990/yr) | 20 | 1,000,000 | 500,000 | Yes | Headlines, Gloom metadata and outbound source links in your app or website |
| Pay per call (x402 on Base) | $0.06 per call | none | 2 per call | no subscription | | One `/v1/stories` call |

Current terms: [gloom.sh/datasets/pricing](https://gloom.sh/datasets/pricing).

## Migrating

| From | Guide | What changes |
| --- | --- | --- |
| NewsAPI.org | [examples/migrate-from-newsapi](examples/migrate-from-newsapi) | `articles[]` to `data[]`, `title` to `headline`, `q` to `tickers` or `query` |
| Finnhub company news | [examples/migrate-from-finnhub](examples/migrate-from-finnhub) | `symbol` to `tickers`, `datetime` to `lastPublishedAt`, `related` to `tickerLinks[]` |

Comparing providers: [financial news APIs](https://gloom.sh/alternatives/financial-news-apis) · [live benchmark](https://gloom.sh/news/benchmark) · [free embeddable widget](https://gloom.sh/widgets).

## Starter kits

| Kit | What it does |
| --- | --- |
| [breaking-discord-bot](examples/breaking-discord-bot) | Posts breaking stories to a Discord channel. `docker compose up -d --build` |
| [websocket-stream](examples/websocket-stream) | Real-time wire in the terminal |
| [research-workflow](examples/research-workflow) | News API and MCP tools in a fixed research workflow with cited output |

## Benchmark

Run Gloom against Finnhub, NewsAPI.org, Marketaux, Massive, Alpha Vantage and Tiingo with your own keys: duplicate ratio, recap and listicle share, ticker precision and first-seen timing. The rules are in the code.

```bash
bun install
bun benchmark/run.ts --tickers AAPL,NVDA,TSLA,MSFT,AMZN --watch 30m
```

[Method and limits](benchmark/README.md).

## MCP server

`https://api.gloom.sh/v1/datasets/mcp`, same key and credits as REST. `news_list` is `GET /v1/stories`. [Setup](https://gloom.sh/datasets/docs/mcp).

## Beyond news

The same key and client reach other Gloom Data bands your plan covers: `client.filings.events()`, `client.market.quotes()`, and `client.request(path, query)` for any route.

## Repository

```text
sdk/typescript   @gloom/sdk (no runtime dependencies)
sdk/python       gloom-data (import gloom)
examples/        starter kits and migration guides
benchmark/       multi-vendor comparison
```

```bash
bun install && bun run typecheck && bun test
python3 -m unittest discover -s sdk/python/tests
```

MIT license.
