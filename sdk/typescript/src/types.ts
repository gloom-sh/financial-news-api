export type Sentiment = "positive" | "neutral" | "negative"

export type TickerRelation =
  | "direct"
  | "parent"
  | "brand"
  | "counterparty"
  | "regulatory"
  | "competitor"

export type DisplayTier = "primary" | "related"

export interface TickerLink {
  symbol: string
  exchange: string
  /** Exchange-qualified listing when known, such as NVDA:NASDAQ. */
  canonicalTicker: string
  relationType: TickerRelation
  displayTier: DisplayTier
  /** 0 to 1. */
  confidence: number
  relevanceScore?: number
  impactScore?: number
  marketCap?: number | null
  priceChangePercent?: number | null
  sentiment?: Sentiment | null
}

export interface Breaking {
  active: boolean
  /** True until confirmed by a second source. */
  provisional: boolean
  kind: string | null
  reason: string | null
  confidence: number | null
  firstDetectedAt: string | null
  confirmedAt: string | null
  lastMeaningfulAt?: string | null
  expiresAt?: string | null
}

export interface StoryItem {
  id: string
  sourceKey: string
  sourceName: string
  title: string
  summary: string | null
  url: string
  publishedAt: string
  hasArticleText?: boolean
}

export interface Story {
  id: string
  headline: string
  summary: string
  /** Factual bullet points, present on stories with several concrete facts. */
  keyFacts?: string[]
  topic?: string
  topics: string[]
  sentiment: Sentiment
  sectors: string[]
  /** single_ticker, multi_ticker, sector, macro, and so on. */
  scope?: string
  firstPublishedAt?: string
  lastPublishedAt: string
  firstSeenAt?: string
  /** since and until compare this field. */
  lastSeenAt: string
  primaryUrl: string
  primarySource?: string
  primaryPublisher: string
  publishers: string[]
  sources?: string[]
  scores?: {
    importance: number
    urgency: number
    marketImpact: number
    novelty: number
    confidence: number
  }
  flags: {
    breaking: boolean
    developing: boolean
    provisional: boolean
    stale: boolean
  }
  breaking: Breaking
  /** Reports merged into this story. */
  variantCount: number
  /** Sources reporting it. */
  sourceCount: number
  tickerLinks: TickerLink[]
  /** Each merged report. Returned by news.get. */
  items?: StoryItem[]
}

export interface Page {
  limit: number | null
  hasMore: boolean
  nextCursor: string | null
  total: number | null
  retryAfter: number | null
}

export interface Meta {
  dataset: string | null
  requestId: string
  asOf: string | null
  dataThrough: string | null
  historyStart: string | null
  updatedAt: string | null
  /** Null for a single record. */
  page: Page | null
  next: string | null
  notices: { code: string; message: string }[]
  [key: string]: unknown
}

export interface ApiResponse<T> {
  data: T
  meta: Meta
}

export interface NewsSource {
  sourceKey: string
  name: string
  enabled: boolean
  filterable: boolean
  qualityRank: number
  url: string | null
}

export interface NewsFacets {
  feeds: { id: string; label: string }[]
  topics: { id: string; label: string; count: number }[]
  sectors: { id: string; label: string; count: number }[]
  sources: { id: string; label: string; count: number }[]
}

export interface NewsListParams {
  feed?: "latest" | "top" | "breaking" | "ticker" | "sector" | "topic"
  /** Symbols, optionally exchange-qualified: "NVDA", "7203:XTKS". */
  tickers?: string | string[]
  tickerTier?: "primary" | "related" | "any"
  tickerRelations?: TickerRelation | TickerRelation[]
  topics?: string | string[]
  sectors?: string | string[]
  sentiment?: Sentiment
  /** 0 to 100. */
  minImportance?: number
  /** 0 to 100. */
  minUrgency?: number
  breaking?: boolean
  since?: string | Date
  until?: string | Date
  query?: string
  /** 1 to 100. */
  limit?: number
  cursor?: string
}

export interface FilingEventsParams {
  symbols?: string | string[]
  from?: string
  to?: string
  limit?: number
  cursor?: string
}

export interface QuoteParams {
  symbols: string | string[]
}

export type QueryValue = string | number | boolean | Date | readonly string[] | null | undefined
export type Query = Record<string, QueryValue>

export interface NewsEvent {
  event: "created" | "updated"
  story: Story
  at: string | number
}

export interface NewsStreamOptions {
  /** Omit for every ticker your plan covers. */
  tickers?: string | string[]
  breakingOnly?: boolean
  minImportance?: number
  /** Stops the stream when aborted. */
  signal?: AbortSignal
  /** Error frames and dropped connections. The stream keeps retrying unless the key is refused. */
  onError?: (error: Error) => void
  /** Connection lifecycle, for logs. */
  onStatus?: (status: "ready" | "subscribed" | "restarting" | "reconnecting") => void
}

export interface WebSocketLike {
  send(data: string): void
  close(code?: number, reason?: string): void
  onmessage: ((event: { data: unknown }) => void) | null
  onclose: ((event: { code: number; reason: string }) => void) | null
  onerror: ((event: unknown) => void) | null
}

export type WebSocketFactory = (
  url: string,
  headers: Record<string, string>,
) => WebSocketLike | Promise<WebSocketLike>

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>

export interface GloomClientOptions {
  /** Defaults to the GLOOM_API_KEY environment variable. */
  apiKey?: string
  baseUrl?: string
  streamUrl?: string
  fetch?: FetchLike
  /** Replaces the runtime WebSocket, for proxies and tests. */
  webSocket?: WebSocketFactory
  /** Per request. Default 30000. */
  timeoutMs?: number
}
