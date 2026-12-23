import { GloomClient, type Story } from "@gloom-sh/sdk"

const webhook = process.env.DISCORD_WEBHOOK_URL
if (!webhook) throw new Error("Set DISCORD_WEBHOOK_URL (Channel settings, Integrations, Webhooks).")

// TICKERS is optional. Free sandbox keys cover AAPL, MSFT, NVDA, AMZN, GOOGL,
// META, TSLA, AMD, NFLX and JPM.
const tickers = process.env.TICKERS?.split(",").map((value) => value.trim()).filter(Boolean)
const colors = { positive: 0x2ea043, neutral: 0x8b949e, negative: 0xf85149 }
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 3)}...` : text)

function embed(story: Story) {
  const pills = [...story.tickerLinks]
    .sort((a, b) => Number(b.displayTier === "primary") - Number(a.displayTier === "primary"))
    .slice(0, 6)
    .map((link) => `\`${link.symbol}\``)
    .join(" ")
  const merged = story.sourceCount > 1 ? `**Merged from ${story.sourceCount} sources**` : "1 source"
  const facts = story.keyFacts?.slice(0, 5).map((fact) => `• ${fact}`).join("\n")
  const link = /^https?:\/\//.test(story.primaryUrl) ? story.primaryUrl : undefined
  return {
    title: clip(story.headline, 256),
    url: link,
    color: colors[story.sentiment] ?? colors.neutral,
    description: clip(
      [
        [pills, merged].filter(Boolean).join("  ·  "),
        facts || story.summary,
        link ? `[Read at ${story.primaryPublisher}](<${link}>)` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
      4000,
    ),
    footer: { text: [story.primaryPublisher, story.breaking.reason].filter(Boolean).join(" · ").slice(0, 200) },
    timestamp: story.lastPublishedAt,
  }
}

async function post(story: Story): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(webhook!, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ embeds: [embed(story)], allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(15_000),
    })
    if (response.ok) return true
    if (response.status !== 429) {
      console.error(`Discord ${response.status}: ${await response.text()}`)
      return false
    }
    const { retry_after = 1 } = (await response.json()) as { retry_after?: number }
    await new Promise((resolve) => setTimeout(resolve, retry_after * 1_000))
  }
  return false
}

const posted = new Set<string>()
const stream = new GloomClient().news.stream({
  tickers,
  breakingOnly: true,
  onStatus: (status) => console.log(`stream ${status}`),
})

for await (const { story } of stream) {
  if (posted.has(story.id)) continue
  posted.add(story.id)
  if (posted.size > 5_000) posted.delete(posted.values().next().value!)
  try {
    if (await post(story)) console.log(`posted ${story.headline}`)
  } catch (error) {
    console.error(`post failed: ${String(error)}`)
  }
}
