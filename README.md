# Financial News API: real-time stock news over REST and WebSocket

Gloom's news API returns one record per event, typed and linked to tickers, with every revision, source counts and publisher links. This repository holds the TypeScript and Python SDKs, starter kits and an open benchmark.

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
npm install @gloom-sh/sdk
```

```ts
import { GloomClient } from "@gloom-sh/sdk"

const gloom = new GloomClient()

const { data } = await gloom.news.list({ tickers: ["NVDA"], limit: 5 })
for (const story of data) console.log(story.sourceCount, story.headline, story.primaryUrl)

for await (const story of gloom.news.iterate({ events: ["guidance_raised", "guidance_cut"], maxItems: 200 })) {
  console.log(story.lastPublishedAt, story.event?.type, story.headline)
}
```

### Python

```bash
pip install "gloom-data[stream,pandas]"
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
        async for event in client.news.stream(tickers=["NVDA", "AAPL"], flash=True):
            print(event["event"], event["story"]["headline"])

asyncio.run(main())
```

```ts
for await (const { event, story } of gloom.news.stream({ tickers: ["NVDA", "AAPL"], flash: true })) {
  console.log(event, story.headline)
}
```

On the wire: wait for `{"type": "ready"}`, then send one message.

```json
{"type": "subscribe", "news": {"tickers": ["NVDA"], "events": ["guidance_raised"], "minImportance": 60, "flash": true}}
```

Stories arrive as `{"type": "news", "event": "created" | "updated", "story": {...}, "at": "..."}`. With `flash`, company releases and filings also arrive as `"event": "flash"` the moment they land, about ten seconds before their stories: a headline, a link and the listings, no scores. On `{"type": "restarting", "closeAt": ...}`, open a replacement before `closeAt`. Both SDKs do this and reconnect after drops. Connect from a server: browsers cannot set the key header. See [streaming docs](https://gloom.sh/datasets/docs/streaming).

### Every version of a story

A story is revised as reports join it. `GET /v1/stories/changes` lists each version as it was served, with what `changed` and when it was `availableAt`, from 23 December 2026.

```ts
let cursor: string | undefined
const since = "2026-12-24T00:00:00Z"
for await (const change of gloom.news.iterateChanges({ since, events: "mna_announced", onCursor: (next) => (cursor = next) })) {
  console.log(change.availableAt, change.version, change.changed, change.story?.headline)
}
```

```python
for change in client.news.iter_changes("2026-12-24T00:00:00Z", events="mna_announced"):
    print(change["availableAt"], change["version"], change["changed"])
```

Send `meta.cursor` back as `cursor` to go on from the last read. Changes return no `meta.page`.

## Response

`GET /v1/stories` answers `{"data": [...], "meta": {...}}`. Page with `meta.page.nextCursor`.

One story as served on 23 December 2026, 1 minute 57 seconds after the company filed, trimmed:

```json
{
  "id": "317e128b-efa1-4435-8450-efedff09a763",
  "headline": "Goosehead Insurance’s third-quarter revenue rose 17% to $110.1 million as net income fell to $12.4 million",
  "summary": "Goosehead Insurance said third-quarter 2026 total revenue rose 17% year over year to $110.1 million, while net income fell to $12.4 million.",
  "keyFacts": [
    "Core revenue, a non-GAAP measure, increased 13% to $94.7 million.",
    "Total written premiums rose 11% to $1.31 billion.",
    "Earnings per share was $0.29, down 15% year over year; adjusted EPS rose 31% to $0.51.",
    "Adjusted EBITDA increased 6% to $33.0 million from $31.1 million."
  ],
  "topics": ["earnings", "earn"],
  "sentiment": "neutral",
  "sectors": ["financials"],
  "event": { "type": "earnings_results", "effect": "mixed", "status": "happened", "confidence": 100 },
  "stage": "first_announcement",
  "isins": ["US38267D1090"],
  "lastPublishedAt": "2026-12-23T22:13:00.000Z",
  "primaryUrl": "https://www.sec.gov/Archives/edgar/data/1726978/000172697826000103/0001726978-26-000103-index.htm",
  "primaryPublisher": "SEC",
  "sourceCount": 2,
  "scores": { "novelty": 94, "urgency": 74, "confidence": 99, "importance": 61, "marketImpact": 42 },
  "tickerLinks": [
    {
      "symbol": "GSHD",
      "exchange": "XNAS",
      "canonicalTicker": "GSHD:XNAS",
      "relationType": "direct",
      "confidence": 0.98
    }
  ],
  "version": 2,
  "revisedAt": "2026-12-23T22:14:52.298Z"
}
```

A breaking story fills `breaking`. Illustrative values for a fictional company:

```json
{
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
| `event` | What happened: one of more than 50 `type`s, its `status`, its `effect` for holders and how sure the type is. Null for the first second or two |
| `stage`, `originalSource` | Where the main report stands, and who it credits |
| `isins` | The ISINs its releases list |
| `version`, `revisedAt` | The story's last revision |
| `sourceCount`, `variantCount` | Sources reporting the event, reports merged into it |
| `keyFacts` | Factual bullet points |
| `tickerLinks[].relationType` | `direct`, `parent`, `brand`, `counterparty`, `regulatory` or `competitor` |
| `tickerLinks[].displayTier` | `primary` or `related` |
| `scores` | `importance`, `urgency`, `marketImpact`, `novelty`, `confidence` |
| `breaking` | State, `kind`, `reason`, `confidence`, detection and confirmation times |

## Filters

`feed`, `tickers`, `tickerTier`, `tickerRelations`, `events`, `topics`, `sectors`, `sentiment`, `minImportance`, `minUrgency`, `breaking`, `since`, `until`, `query`, `limit` (1 to 100), `cursor`. Qualify ambiguous symbols with an exchange (`7203:XTKS`). Python uses snake_case names.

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
sdk/typescript   @gloom-sh/sdk (no runtime dependencies)
sdk/python       gloom-data (import gloom)
examples/        starter kits and migration guides
benchmark/       multi-vendor comparison
```

```bash
bun install && bun run typecheck && bun test
python3 -m unittest discover -s sdk/python/tests
```

MIT license.
