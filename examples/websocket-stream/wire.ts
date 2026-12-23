import { GloomClient } from "@gloom-sh/sdk"

// Usage: bun wire.ts NVDA AAPL    (ALL=1 to include stories that are not breaking)
const tickers = process.argv.slice(2)
const stream = new GloomClient().news.stream({
  tickers,
  breakingOnly: process.env.ALL !== "1",
  onStatus: (status) => console.error(`# ${status}`),
  onError: (error) => console.error(`# ${error.message}`),
})

process.on("SIGINT", () => stream.close())

for await (const { event, story } of stream) {
  const symbols = story.tickerLinks.map((link) => link.symbol).slice(0, 4).join(",")
  const time = new Date(story.lastPublishedAt).toISOString().slice(11, 19)
  const mark = event === "updated" ? "~" : "+"
  console.log(`${time}Z ${mark} [${symbols}] ${story.headline} (${story.primaryPublisher}, ${story.sourceCount} src)`)
}
