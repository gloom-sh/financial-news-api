#!/usr/bin/env bun
import { mkdir, writeFile } from "node:fs/promises"
import { parseArgs } from "node:util"
import { type Article, firstSeenDeltas, sameEvent, type Sighting } from "./metrics.ts"
import { buildReport, markdown, type VendorResult } from "./report.ts"
import { VENDORS, type Vendor } from "./vendors.ts"

const HELP = `Usage: bun benchmark/run.ts [options]

  --tickers AAPL,NVDA,TSLA,MSFT,AMZN   Symbols to compare
  --hours 24                           How far back to read
  --watch 30m                          Then poll for new headlines (s, m or h)
  --interval 60s                       Poll interval while watching
  --out benchmark/out                  Where report.md and report.json go

Keys (environment): ${VENDORS.map((v) => v.env).join(", ")}
A vendor without a key is skipped.`

export function duration(text: string): number {
  const match = /^(\d+)(s|m|h)$/.exec(text)
  if (!match) throw new Error(`Bad duration "${text}". Use 45s, 30m or 2h.`)
  return Number(match[1]) * { s: 1_000, m: 60_000, h: 3_600_000 }[match[2] as "s" | "m" | "h"]
}

async function read(vendor: Vendor, tickers: string[], since: Date): Promise<VendorResult> {
  const result: VendorResult = { vendor: vendor.name, articles: [], errors: [], capped: [] }
  // One ticker at a time keeps free tiers within their rate limits.
  for (const ticker of tickers) {
    try {
      const articles = await vendor.fetch(ticker, since, process.env[vendor.env]!)
      // Vendors that filter by date only can return older items.
      result.articles.push(...articles.filter((a) => a.title && Date.parse(a.publishedAt) >= since.getTime()))
      if (articles.length >= 100) result.capped.push(ticker)
    } catch (error) {
      result.errors.push(`${ticker}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return result
}

async function watch(vendors: Vendor[], tickers: string[], total: number, interval: number) {
  const known = new Map<string, Article[]>(vendors.map((v) => [v.name, []]))
  const ready = new Set<string>()
  const sightings: (Sighting & { ticker: string })[] = []
  const since = new Date(Date.now() - 6 * 3_600_000)
  const end = Date.now() + total
  console.error(`Watching until ${new Date(end).toISOString()}, polling every ${interval / 1000}s.`)
  while (true) {
    const started = Date.now()
    await Promise.all(
      vendors.map(async (vendor) => {
        for (const ticker of tickers) {
          let articles: Article[]
          try {
            articles = await vendor.fetch(ticker, since, process.env[vendor.env]!)
          } catch (error) {
            console.error(`${vendor.name} ${ticker}: ${error instanceof Error ? error.message : error}`)
            continue
          }
          const seen = known.get(vendor.name)!
          const baseline = !ready.has(`${vendor.name} ${ticker}`)
          ready.add(`${vendor.name} ${ticker}`)
          for (const article of articles) {
            if (!article.title) continue
            if (seen.some((old) => old.ticker === ticker && old.url === article.url)) continue
            const repeat = seen.some((old) => old.ticker === ticker && sameEvent(old, article))
            seen.push(article)
            // The first successful read is what already existed; only later arrivals are timed.
            if (baseline || repeat) continue
            const seenAt = new Date().toISOString()
            sightings.push({ vendor: vendor.name, ticker, title: article.title, publishedAt: article.publishedAt, seenAt })
            console.error(`${seenAt} ${vendor.name} ${ticker} ${article.title}`)
          }
        }
      }),
    )
    if (Date.now() + interval > end) break
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, interval - (Date.now() - started))))
  }
  // Drop events a vendor already had before the watch: it was not slower, it was earlier.
  const fresh = sightings.filter((s) =>
    [...known.values()].every((articles) =>
      articles.every(
        (a) => a.ticker !== s.ticker || Date.parse(a.publishedAt) >= end - total - 15 * 60_000 || !sameEvent(a, s),
      ),
    ),
  )
  return tickers.flatMap((ticker) => firstSeenDeltas(fresh.filter((s) => s.ticker === ticker)))
}

async function main() {
  const { values } = parseArgs({
    options: {
      tickers: { type: "string", default: "AAPL,NVDA,TSLA,MSFT,AMZN" },
      hours: { type: "string", default: "24" },
      watch: { type: "string" },
      interval: { type: "string", default: "60s" },
      out: { type: "string", default: "benchmark/out" },
      help: { type: "boolean", short: "h" },
    },
  })
  if (values.help) return console.log(HELP)

  const tickers = values.tickers.split(",").map((t) => t.trim().toUpperCase()).filter(Boolean)
  const hours = Number(values.hours)
  if (!tickers.length || !(hours > 0)) throw new Error(HELP)
  const watchFor = values.watch ? duration(values.watch) : 0
  const interval = duration(values.interval)

  const vendors = VENDORS.filter((v) => process.env[v.env])
  const skipped = VENDORS.filter((v) => !process.env[v.env]).map((v) => `${v.name} (${v.env})`)
  if (!vendors.length) throw new Error(`No keys found.\n\n${HELP}`)

  const calls = vendors.length ? tickers.length * (1 + (watchFor ? Math.floor(watchFor / interval) + 1 : 0)) : 0
  console.error(`Up to ${calls} calls per vendor. Gloom bills 1 call each; check free-tier daily quotas.`)

  const since = new Date(Date.now() - hours * 3_600_000)
  const results = await Promise.all(vendors.map((vendor) => read(vendor, tickers, since)))
  const firstSeen = watchFor ? await watch(vendors, tickers, watchFor, interval) : undefined
  const report = buildReport(results, { tickers, hours, skipped, firstSeen })

  await mkdir(values.out, { recursive: true })
  const text = markdown(report)
  await writeFile(`${values.out}/report.md`, text)
  await writeFile(`${values.out}/report.json`, `${JSON.stringify(report, null, 2)}\n`)
  console.log(text)
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
