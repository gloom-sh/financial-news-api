import { type Article, type LeadRow, metrics, type Metrics, NOISE_RULES, SIMILARITY } from "./metrics.ts"

export interface VendorResult {
  vendor: string
  articles: Article[]
  errors: string[]
  /** Tickers whose response filled the page, so more items exist. */
  capped: string[]
}

export interface Report {
  generatedAt: string
  tickers: string[]
  hours: number
  vendors: (Metrics & { vendor: string; errors: string[]; capped: string[] })[]
  skipped: string[]
  firstSeen?: LeadRow[]
}

export function buildReport(
  results: VendorResult[],
  input: { tickers: string[]; hours: number; skipped: string[]; firstSeen?: LeadRow[] },
): Report {
  return {
    generatedAt: new Date().toISOString(),
    tickers: input.tickers,
    hours: input.hours,
    vendors: results.map((r) => ({ vendor: r.vendor, ...metrics(r.articles), errors: r.errors, capped: r.capped })),
    skipped: input.skipped,
    firstSeen: input.firstSeen,
  }
}

export function markdown(report: Report): string {
  const percent = (value: number | null) => (value === null ? "n/a" : `${(value * 100).toFixed(1)}%`)
  const lines = [
    "# News API benchmark",
    "",
    `Run ${report.generatedAt}. Tickers: ${report.tickers.join(", ")}. Window: ${report.hours}h.`,
    "",
    "| Vendor | Items | Unique events | Items per event | Noise share | Named in headline | Vendor marks primary | Reports merged |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...report.vendors.map((v) => {
      // Nothing read: show no numbers instead of zeros.
      if (!v.items && v.errors.length) return `| ${v.vendor} | error | | | | | | |`
      const name = v.capped.length || v.errors.length ? `${v.vendor} *` : v.vendor
      return `| ${name} | ${v.items} | ${v.events} | ${v.itemsPerEvent?.toFixed(2) ?? "n/a"} | ${percent(v.noiseShare)} | ${percent(v.namedShare)} | ${percent(v.vendorPrimaryShare)} | ${v.reportsMerged ?? "n/a"} |`
    }),
    "",
  ]
  for (const v of report.vendors) {
    if (v.capped.length) lines.push(`\\* ${v.vendor}: first page only for ${v.capped.join(", ")}, so its counts are a floor.`)
    if (v.errors.length) lines.push(`\\* ${v.vendor} errors: ${v.errors.join("; ")}`)
  }
  if (report.skipped.length) lines.push("", `Not run (no key): ${report.skipped.join(", ")}.`)
  if (report.firstSeen) {
    lines.push("", "## First seen", "")
    if (!report.firstSeen.length) lines.push("No new event reached two or more vendors during the watch.")
    else {
      lines.push("| Headline | First | Seconds behind |", "| --- | --- | --- |")
      for (const row of report.firstSeen) {
        const behind = Object.entries(row.delays)
          .filter(([vendor]) => vendor !== row.first)
          .map(([vendor, seconds]) => `${vendor} +${seconds}`)
          .join(", ")
        lines.push(`| ${row.headline.replace(/\|/g, "\\|")} | ${row.first} | ${behind} |`)
      }
    }
  }
  lines.push(
    "",
    `Method: headlines cluster per ticker at Jaccard ${SIMILARITY} within 48h. Noise is ${NOISE_RULES.length} headline rules (${NOISE_RULES.map((r) => r.id).join(", ")}). See metrics.ts.`,
    "",
  )
  return lines.join("\n")
}
