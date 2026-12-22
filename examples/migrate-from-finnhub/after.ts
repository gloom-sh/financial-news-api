const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10)
const response = await fetch(`https://api.gloom.sh/v1/stories?tickers=NVDA&since=${day(7)}&limit=100`, { headers: { "x-api-key": process.env.GLOOM_API_KEY! } })
const { data } = (await response.json()) as { data: { lastPublishedAt: string; headline: string; primaryUrl: string }[] }
for (const story of data) console.log(story.lastPublishedAt, story.headline, story.primaryUrl)
