/** Every rule and metric the benchmark applies. The same code runs on every vendor, Gloom included. */

export interface Article {
  vendor: string
  ticker: string
  title: string
  url: string
  publishedAt: string
  /** The vendor's own signal that the ticker is the main subject. Undefined when it gives none. */
  vendorPrimary?: boolean
  /** Reports the vendor says it merged into this item. */
  merged?: number
}

export interface NoiseRule {
  id: string
  pattern: RegExp
}

/** Headline patterns counted as recap or listicle noise. Edit them and rerun. */
export const NOISE_RULES: readonly NoiseRule[] = [
  { id: "why-did-it-move", pattern: /\bwhy\b.{0,60}\b(stock|shares)\b.{0,60}\b(today|this week|up|down|mov\w*|soar\w*|sink\w*|fell|falling|jump\w*|plung\w*|surg\w*|drop\w*|trading)\b/i },
  { id: "why-ticker-moved", pattern: /^why\b.{0,60}\b(soared|sank|jumped|plunged|surged|popped|tumbled|crashed|rallied|dropped|skyrocketed)\b/i },
  { id: "heres-why", pattern: /\bhere(?:'|\u2019)?s (why|what you (need|should))\b/i },
  { id: "listicle", pattern: /^\s*(the )?(top\s+)?(\d{1,2}|two|three|four|five|seven|ten)\s+(\w+[\s-]){0,4}?(stocks?|etfs?|reasons|things)\b/i },
  { id: "best-stocks", pattern: /\b(best|top)\b.{0,30}\bstocks? to (buy|watch|own|hold)\b/i },
  { id: "buy-sell-question", pattern: /\b(should you (buy|sell)|is .{0,60}\b(stock )?a (good )?(buy|sell)\b|(buy|sell),? (sell,? )?or (hold|sell))/i },
  { id: "if-you-invested", pattern: /\bif you(?:'d| had)? invested\b/i },
  { id: "millionaire-bait", pattern: /\b(millionaire[- ]maker|make you a millionaire|set you up for life)\b/i },
  { id: "which-is-better", pattern: /\b(which|what)\b.{0,40}\b(is (the )?better|better) (stock|buy|investment)\b/i },
  { id: "holding-filing-mill", pattern: /\b(shares (of|in) .{0,80}\b(bought|sold|acquired|purchased) by|(stake|position|holdings) in .{0,80}\b(lowered|raised|boosted|trimmed|increased|decreased|cut|lifted) by|(buys|sells|acquires|purchases) [\d,]+ shares)\b/i },
]

export function noiseRule(title: string): string | null {
  return NOISE_RULES.find((rule) => rule.pattern.test(title))?.id ?? null
}

const STOPWORDS = new Set(
  "a an and are as at be by for from has in inc into is its of on or says said shares stock that the to with will after over corp".split(" "),
)

export function titleTokens(title: string): Set<string> {
  const bare = title.replace(/\s+[-|]\s+[\w.&' ]{2,30}$/, "")
  const words = bare.toLowerCase().replace(/(\d),(?=\d)/g, "$1").match(/[a-z0-9$%]+(?:\.\d+)?/g) ?? []
  return new Set(words.filter((word) => word.length > 1 && !STOPWORDS.has(word)))
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0
  let shared = 0
  for (const word of a) if (b.has(word)) shared++
  return shared / (a.size + b.size - shared)
}

export const SIMILARITY = 0.5
const WINDOW_MS = 48 * 3_600_000

export function sameEvent(a: { title: string; publishedAt: string }, b: { title: string; publishedAt: string }): boolean {
  const gap = Math.abs(Date.parse(a.publishedAt) - Date.parse(b.publishedAt))
  if (gap > WINDOW_MS) return false
  return jaccard(titleTokens(a.title), titleTokens(b.title)) >= SIMILARITY
}

/**
 * Groups headlines about one event: token overlap (Jaccard) of at least 0.5
 * with any member, within 48 hours. Word overlap misses rewrites that share
 * few words, so counts are an upper bound on unique events.
 */
export function cluster<T extends { title: string; publishedAt: string }>(items: readonly T[]): T[][] {
  const groups: T[][] = []
  const ordered = [...items].sort((a, b) => Date.parse(a.publishedAt) - Date.parse(b.publishedAt))
  for (const item of ordered) {
    const group = groups.find((members) => members.some((member) => sameEvent(member, item)))
    if (group) group.push(item)
    else groups.push([item])
  }
  return groups
}

/** Names a headline can use for a symbol. Unknown symbols match by symbol only. */
export const ALIASES: Record<string, string[]> = {
  AAPL: ["Apple"],
  MSFT: ["Microsoft"],
  NVDA: ["Nvidia"],
  AMZN: ["Amazon"],
  GOOGL: ["Google", "Alphabet"],
  META: ["Meta Platforms", "Meta"],
  TSLA: ["Tesla"],
  AMD: ["Advanced Micro Devices"],
  NFLX: ["Netflix"],
  JPM: ["JPMorgan", "JP Morgan"],
}

export function namedInHeadline(title: string, ticker: string): boolean {
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  // Symbols match case-sensitively so that META does not match "metals".
  if (new RegExp(`(^|[^A-Za-z0-9])${escape(ticker)}($|[^A-Za-z0-9])`).test(title)) return true
  return (ALIASES[ticker] ?? []).some((name) => new RegExp(`\\b${escape(name)}\\b`, "i").test(title))
}

export interface Metrics {
  items: number
  events: number
  /** items divided by events. 1.00 means no duplicates. */
  itemsPerEvent: number | null
  noiseShare: number | null
  namedShare: number | null
  /** Null when the vendor has no primary-subject signal. */
  vendorPrimaryShare: number | null
  reportsMerged: number | null
}

/** Clustering runs per ticker: one story about two tickers counts under each. */
export function metrics(articles: readonly Article[]): Metrics {
  const share = (count: number, total: number) => (total ? count / total : null)
  const tickers = new Set(articles.map((article) => article.ticker))
  let events = 0
  for (const ticker of tickers) events += cluster(articles.filter((a) => a.ticker === ticker)).length
  const flagged = articles.filter((a) => a.vendorPrimary !== undefined)
  const merged = articles.filter((a) => a.merged !== undefined)
  return {
    items: articles.length,
    events,
    itemsPerEvent: share(articles.length, events),
    noiseShare: share(articles.filter((a) => noiseRule(a.title)).length, articles.length),
    namedShare: share(articles.filter((a) => namedInHeadline(a.title, a.ticker)).length, articles.length),
    vendorPrimaryShare: share(flagged.filter((a) => a.vendorPrimary).length, flagged.length),
    reportsMerged: merged.length ? merged.reduce((sum, a) => sum + a.merged!, 0) : null,
  }
}

export interface Sighting {
  vendor: string
  title: string
  publishedAt: string
  seenAt: string
}

export interface LeadRow {
  headline: string
  first: string
  /** Seconds each vendor showed the event after the first one did. */
  delays: Record<string, number>
}

/** Events seen by two or more vendors, with first-seen differences. */
export function firstSeenDeltas(sightings: readonly Sighting[]): LeadRow[] {
  return cluster(sightings).flatMap((group) => {
    const ordered = [...group].sort((a, b) => Date.parse(a.seenAt) - Date.parse(b.seenAt))
    const start = ordered[0]!
    const delays: Record<string, number> = {}
    for (const sighting of ordered) {
      delays[sighting.vendor] ??= Math.round((Date.parse(sighting.seenAt) - Date.parse(start.seenAt)) / 1000)
    }
    return Object.keys(delays).length > 1 ? [{ headline: start.title, first: start.vendor, delays }] : []
  })
}
