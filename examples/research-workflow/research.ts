/**
 * A research workflow with fixed steps: gather stories (REST), rank them,
 * add quotes (MCP), and print one JSON brief with a source link per claim.
 * Usage: bun research.ts NVDA AMD
 */
import { GloomClient, type Story } from "@gloom-sh/sdk"

const MCP_URL = "https://api.gloom.sh/v1/datasets/mcp"

async function mcp(method: string, params: object): Promise<any> {
  const response = await fetch(MCP_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.GLOOM_API_KEY}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(30_000),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`MCP ${response.status}: ${text.slice(0, 300)}`)
  const data = text.startsWith("{") ? text : text.match(/^data: (.*)$/m)?.[1]
  const message = JSON.parse(data ?? "{}")
  if (message.error) throw new Error(message.error.message)
  return message.result
}

async function callTool(name: string, args: object): Promise<unknown> {
  const result = await mcp("tools/call", { name, arguments: args })
  const text = result.content?.[0]?.text ?? ""
  if (result.isError) throw new Error(text)
  return result.structuredContent ?? JSON.parse(text)
}

const score = (story: Story) =>
  (story.breaking.active ? 100 : 0) + (story.scores?.importance ?? 0) + Math.min(story.sourceCount, 10) * 3

const tickers = process.argv.slice(2).map((value) => value.toUpperCase())
if (!tickers.length) tickers.push("NVDA")

const gloom = new GloomClient()
const since = new Date(Date.now() - 24 * 3_600_000)
const gaps: string[] = []

// 1. Gather: one primary-ticker query per symbol.
const stories = new Map<string, Story>()
for (const ticker of tickers) {
  let found = 0
  for await (const story of gloom.news.iterate({
    tickers: ticker,
    tickerTier: "primary",
    since,
    limit: 50,
    maxItems: 50,
  })) {
    stories.set(story.id, story)
    found++
  }
  if (!found) gaps.push(`No stories for ${ticker} in the last 24 hours.`)
}

// 2. Rank: breaking, then importance and independent sources.
const evidence = [...stories.values()]
  .sort((a, b) => score(b) - score(a))
  .slice(0, 8)
  .map((story) => ({
    storyId: story.id,
    headline: story.headline,
    keyFacts: story.keyFacts ?? [],
    sentiment: story.sentiment,
    sourceCount: story.sourceCount,
    breaking: story.breaking.active ? story.breaking.reason : null,
    tickers: story.tickerLinks.map((link) => ({ symbol: link.symbol, relation: link.relationType })),
    publisher: story.primaryPublisher,
    url: story.primaryUrl,
    publishedAt: story.lastPublishedAt,
  }))

// 3. Enrich through MCP. A plan without quotes still produces a brief.
let quotes: unknown = null
try {
  quotes = await callTool("market_quotes", { symbols: tickers.join(",") })
} catch (error) {
  gaps.push(`Quotes unavailable: ${String(error).slice(0, 200)}`)
}

console.log(JSON.stringify({ generatedAt: new Date().toISOString(), tickers, evidence, quotes, gaps }, null, 2))
