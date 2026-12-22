import { describe, expect, test } from "bun:test"
import { type Article, cluster, firstSeenDeltas, metrics, namedInHeadline, noiseRule } from "./metrics.ts"

const article = (title: string, extra: Partial<Article> = {}): Article => ({
  vendor: "v",
  ticker: "NVDA",
  title,
  url: title,
  publishedAt: "2026-12-01T12:00:00Z",
  ...extra,
})

describe("noise classifier", () => {
  test.each([
    ["Why Did Nvidia Stock Move Today?", "why-did-it-move"],
    ["Why Tesla Soared This Morning", "why-ticker-moved"],
    ["Apple is falling: here's why", "heres-why"],
    ["3 Magnificent Chip Stocks to Own", "listicle"],
    ["The best dividend stocks to buy now", "best-stocks"],
    ["Should You Buy Amazon Before Earnings?", "buy-sell-question"],
    ["If you had invested $1,000 in Netflix in 2015", "if-you-invested"],
    ["This chipmaker could be a millionaire-maker", "millionaire-bait"],
    ["Nvidia vs. AMD: which is the better stock?", "which-is-better"],
    ["Acme Capital LLC buys 4,210 shares of Microsoft", "holding-filing-mill"],
  ])("%s", (title, rule) => {
    expect(noiseRule(title)).toBe(rule)
  })

  test.each([
    "Nvidia reports record data center revenue",
    "Tesla recalls 120,000 vehicles over door latch fault",
    "Microsoft to acquire cybersecurity firm for $3 billion",
    "Apple shares fall after EU fines company 500 million euros",
    "3M raises full-year guidance",
    "Why regulators are suing Meta",
    "Amazon sells $15 billion of bonds",
  ])("keeps: %s", (title) => {
    expect(noiseRule(title)).toBeNull()
  })
})

describe("deduplication", () => {
  test("merges rewrites of one event, not different events", () => {
    const groups = cluster([
      article("Nvidia to invest $2 billion in Synopsys"),
      article("Nvidia will invest $2 billion in chip design firm Synopsys - Reuters"),
      article("Nvidia faces new export curbs to China"),
    ])
    expect(groups.map((g) => g.length).sort()).toEqual([1, 2])
  })

  test("the same words days apart are separate events", () => {
    const groups = cluster([
      article("Nvidia announces quarterly dividend"),
      article("Nvidia announces quarterly dividend", { publishedAt: "2026-12-09T12:00:00Z" }),
    ])
    expect(groups).toHaveLength(2)
  })

  test("metrics count per ticker and ignore missing vendor signals", () => {
    const result = metrics([
      article("Nvidia to invest $2 billion in Synopsys", { vendorPrimary: true, merged: 4 }),
      article("Nvidia to invest $2 billion in Synopsys", { vendorPrimary: false, merged: 1 }),
      article("Nvidia to invest $2 billion in Synopsys", { ticker: "SNPS" }),
      article("Should you buy chip stocks?"),
    ])
    expect(result).toEqual({
      items: 4,
      events: 3,
      itemsPerEvent: 4 / 3,
      noiseShare: 0.25,
      namedShare: 0.5,
      vendorPrimaryShare: 0.5,
      reportsMerged: 5,
    })
    expect(metrics([]).itemsPerEvent).toBeNull()
    expect(metrics([article("x")]).vendorPrimaryShare).toBeNull()
  })

  test("symbols match as whole words", () => {
    expect(namedInHeadline("Metals rally", "META")).toBe(false)
    expect(namedInHeadline("(NASDAQ:META) rises", "META")).toBe(true)
    expect(namedInHeadline("Alphabet wins ruling", "GOOGL")).toBe(true)
  })

  test("first-seen deltas need two vendors", () => {
    const sighting = (vendor: string, title: string, seenAt: string) => ({
      vendor,
      title,
      publishedAt: seenAt,
      seenAt,
    })
    expect(
      firstSeenDeltas([
        sighting("B", "Nvidia to invest $2 billion in Synopsys", "2026-12-01T12:01:30Z"),
        sighting("A", "Nvidia to invest $2 billion in Synopsys", "2026-12-01T12:00:00Z"),
        sighting("A", "Unrelated headline about oil", "2026-12-01T12:00:00Z"),
      ]),
    ).toEqual([{ headline: "Nvidia to invest $2 billion in Synopsys", first: "A", delays: { A: 0, B: 90 } }])
  })
})
