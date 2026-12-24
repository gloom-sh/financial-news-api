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
  /** Exchange-qualified listing when known, such as NVDA:XNAS. */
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

/** What a story reports. New types may be added. */
export type NewsEventType =
  | "earnings_results"
  | "earnings_preliminary"
  | "guidance_raised"
  | "guidance_cut"
  | "guidance_other"
  | "operating_update"
  | "earnings_date"
  | "mna_announced"
  | "mna_talks"
  | "mna_completed"
  | "mna_terminated"
  | "divestiture"
  | "stake_change"
  | "equity_offering"
  | "debt_financing"
  | "ipo_listing"
  | "delisting_halt"
  | "index_change"
  | "private_funding"
  | "buyback"
  | "dividend"
  | "stock_split"
  | "fund_notice"
  | "shareholder_meeting"
  | "management_change"
  | "layoffs_restructuring"
  | "labor_action"
  | "bankruptcy_distress"
  | "contract_award"
  | "partnership"
  | "product_launch"
  | "capex_expansion"
  | "operational_disruption"
  | "clinical_trial"
  | "regulatory_approval"
  | "resource_result"
  | "lawsuit"
  | "investigation_fine"
  | "accounting_issue"
  | "analyst_rating"
  | "credit_rating"
  | "short_report"
  | "price_move"
  | "options_flow"
  | "central_bank"
  | "economic_data"
  | "government_policy"
  | "geopolitics"
  | "commodity_supply"
  | "opinion_analysis"
  | "award_marketing"
  | "research_report"
  | "other"

export interface StoryEvent {
  type: NewsEventType
  /** rumored and proposed are not done; commentary reports nothing new. */
  status: "happened" | "scheduled" | "proposed" | "rumored" | "denied" | "commentary" | null
  /** For holders of the main company. */
  effect: "positive" | "negative" | "mixed" | "none" | null
  /** How sure the type is, 0 to 100. */
  confidence: number | null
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
  /** Null until read, a second or two after the story, and before 23 December 2026. */
  event?: StoryEvent | null
  /** Where the main report stands: first_announcement, confirmation, and so on. */
  stage?: string | null
  /** Who the main report credits, such as Reuters. */
  originalSource?: string | null
  /** The ISINs its releases list. */
  isins?: string[]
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
  /** The number of its last version, and when that was served. */
  version?: number | null
  revisedAt?: string | null
  /** Each merged report. Returned by news.get. */
  items?: StoryItem[]
}

/** One version of a story, as it was served. */
export interface StoryChange {
  id: string
  storyId: string
  version: number
  kind: "new" | "revised" | "merged"
  /** What differs from the version before: headline, event, tickers, scores... */
  changed: string[]
  /** When a reader could first have had it. */
  availableAt: string
  /** The story a merged one went into. */
  mergedInto: string | null
  story: Partial<Story> | null
}

/** A release or filing as it arrives, before its story. */
export interface NewsFlash {
  id: string
  headline: string
  primaryUrl: string
  primaryPublisher: string | null
  firstPublishedAt: string
  firstSeenAt: string
  tickerLinks: Pick<TickerLink, "symbol" | "exchange" | "canonicalTicker">[]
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
  /** Where news.changes goes on from. */
  cursor?: string | null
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
  /** Stories that report one of these. */
  events?: NewsEventType | NewsEventType[]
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

export interface NewsChangesParams {
  /** Versions served at or after this. Still sent with a cursor. */
  since: string | Date
  tickers?: string | string[]
  events?: NewsEventType | NewsEventType[]
  /** meta.cursor of the last read. */
  cursor?: string
  /** 1 to 100. */
  limit?: number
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

/** Sent only to a stream opened with flash: true. */
export interface NewsFlashEvent {
  event: "flash"
  story: NewsFlash
  at: string | number
}

export interface NewsStreamOptions {
  /** Omit for every ticker your plan covers. */
  tickers?: string | string[]
  breakingOnly?: boolean
  minImportance?: number
  /** Only stories that report one of these. */
  events?: NewsEventType | NewsEventType[]
  /** Also each release and filing as it arrives, before its story. */
  flash?: boolean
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
