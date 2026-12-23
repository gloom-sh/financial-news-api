# @gloom-sh/sdk

TypeScript client for the [Gloom financial news API](https://gloom.sh/news). No runtime dependencies. Node 22+, Bun, Deno, Cloudflare Workers.

```bash
npm install @gloom-sh/sdk
export GLOOM_API_KEY=gds_...
```

```ts
import { GloomClient } from "@gloom-sh/sdk"

const gloom = new GloomClient()
const { data, meta } = await gloom.news.list({ tickers: ["NVDA"], limit: 10 })

for await (const { event, story } of gloom.news.stream({ breakingOnly: true })) {
  console.log(event, story.headline, story.sourceCount)
}
```

| Call | Request |
| --- | --- |
| `news.list(params)` | `GET /v1/stories` |
| `news.iterate(params)` | every page, following `meta.page.nextCursor` |
| `news.get(id)` | `GET /v1/stories/{id}` |
| `news.sources()` | `GET /v1/stories/sources` |
| `news.facets()` | `GET /v1/stories/facets` |
| `news.stream(options)` | `wss://api.gloom.sh/v1/datasets/stream` |
| `filings.events(params)` | `GET /v1/filing-events` |
| `market.quotes(params)` | `GET /v1/market/quotes` |
| `request(path, query)` | any `GET` route |

REST calls resolve to the API envelope `{ data, meta }` and throw `GloomApiError` (`status`, `code`, `message`, `reasonCode`, `candidates`, `docUrl`, `requestId`, `retryAfter`).

`news.iterate` costs one call per page. Pass `maxItems` to stop early.

The stream resubscribes after drops and hands off on `restarting` without a gap. Call `stream.close()`, break out of the loop, or pass an `AbortSignal` to stop. It needs a server runtime: browsers cannot set the key header on a WebSocket, and a key must not ship to a browser.
