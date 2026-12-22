import { ALIASES, type Article } from "./metrics.ts"

export interface Vendor {
  name: string
  env: string
  fetch(ticker: string, since: Date, key: string): Promise<Article[]>
}

/** Errors name the status only: some vendors take the key in the URL. */
async function getJson(url: URL, headers: Record<string, string> = {}): Promise<any> {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

function url(base: string, params: Record<string, string | number>): URL {
  const result = new URL(base)
  for (const [name, value] of Object.entries(params)) result.searchParams.set(name, String(value))
  return result
}

function list(value: unknown): any[] {
  if (Array.isArray(value)) return value
  throw new Error("unexpected response (check the key and quota)")
}

const day = (date: Date) => date.toISOString().slice(0, 10)

export const VENDORS: Vendor[] = [
  {
    name: "Gloom",
    env: "GLOOM_API_KEY",
    async fetch(ticker, since, key) {
      const body = await getJson(
        url("https://api.gloom.sh/v1/stories", { tickers: ticker, since: since.toISOString(), limit: 100 }),
        { authorization: `Bearer ${key}` },
      )
      return list(body.data).map((story) => ({
        vendor: "Gloom",
        ticker,
        title: story.headline,
        url: story.primaryUrl,
        publishedAt: story.lastPublishedAt,
        vendorPrimary: (story.tickerLinks ?? []).some(
          (link: any) => link.symbol === ticker && link.displayTier === "primary",
        ),
        merged: story.variantCount,
      }))
    },
  },
  {
    name: "Finnhub",
    env: "FINNHUB_API_KEY",
    async fetch(ticker, since, key) {
      const body = await getJson(
        url("https://finnhub.io/api/v1/company-news", { symbol: ticker, from: day(since), to: day(new Date()) }),
        { "x-finnhub-token": key },
      )
      return list(body).map((item) => ({
        vendor: "Finnhub",
        ticker,
        title: item.headline,
        url: item.url,
        publishedAt: new Date(item.datetime * 1000).toISOString(),
      }))
    },
  },
  {
    name: "NewsAPI",
    env: "NEWSAPI_KEY",
    async fetch(ticker, since, key) {
      const query = [ticker, ...(ALIASES[ticker] ?? [])].map((term) => `"${term}"`).join(" OR ")
      const body = await getJson(
        url("https://newsapi.org/v2/everything", {
          q: query,
          from: since.toISOString().slice(0, 19),
          language: "en",
          sortBy: "publishedAt",
          pageSize: 100,
        }),
        { "x-api-key": key },
      )
      return list(body.articles).map((item) => ({
        vendor: "NewsAPI",
        ticker,
        title: item.title,
        url: item.url,
        publishedAt: item.publishedAt,
      }))
    },
  },
  {
    name: "Marketaux",
    env: "MARKETAUX_API_KEY",
    async fetch(ticker, since, key) {
      const body = await getJson(
        url("https://api.marketaux.com/v1/news/all", {
          symbols: ticker,
          filter_entities: "false",
          language: "en",
          published_after: since.toISOString().slice(0, 16),
          limit: 100,
          api_token: key,
        }),
      )
      return list(body.data).map((item) => {
        const entities: any[] = item.entities ?? []
        const best = Math.max(0, ...entities.map((entity) => entity.match_score ?? 0))
        return {
          vendor: "Marketaux",
          ticker,
          title: item.title,
          url: item.url,
          publishedAt: item.published_at,
          vendorPrimary: entities.some((e) => e.symbol === ticker && (e.match_score ?? 0) >= best),
        }
      })
    },
  },
  {
    name: "Massive",
    env: "MASSIVE_API_KEY",
    async fetch(ticker, since, key) {
      const body = await getJson(
        url("https://api.massive.com/v2/reference/news", {
          ticker,
          "published_utc.gte": since.toISOString(),
          limit: 100,
        }),
        { authorization: `Bearer ${key}` },
      )
      return list(body.results ?? (body.status === "OK" ? [] : undefined)).map((item) => ({
        vendor: "Massive",
        ticker,
        title: item.title,
        url: item.article_url,
        publishedAt: item.published_utc,
      }))
    },
  },
  {
    name: "Alpha Vantage",
    env: "ALPHAVANTAGE_API_KEY",
    async fetch(ticker, since, key) {
      const body = await getJson(
        url("https://www.alphavantage.co/query", {
          function: "NEWS_SENTIMENT",
          tickers: ticker,
          time_from: since.toISOString().slice(0, 16).replace(/[-:]/g, ""),
          limit: 200,
          apikey: key,
        }),
      )
      return list(body.feed).map((item) => {
        const scores: any[] = item.ticker_sentiment ?? []
        const best = Math.max(0, ...scores.map((s) => Number(s.relevance_score)))
        return {
          vendor: "Alpha Vantage",
          ticker,
          title: item.title,
          url: item.url,
          publishedAt: item.time_published.replace(
            /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/,
            "$1-$2-$3T$4:$5:$6Z",
          ),
          vendorPrimary: scores.some((s) => s.ticker === ticker && Number(s.relevance_score) >= best),
        }
      })
    },
  },
  {
    name: "Tiingo",
    env: "TIINGO_API_KEY",
    async fetch(ticker, since, key) {
      const body = await getJson(
        url("https://api.tiingo.com/tiingo/news", { tickers: ticker.toLowerCase(), startDate: day(since), limit: 100 }),
        { authorization: `Token ${key}` },
      )
      return list(body).map((item) => ({
        vendor: "Tiingo",
        ticker,
        title: item.title,
        url: item.url,
        publishedAt: item.publishedDate,
      }))
    },
  },
]
