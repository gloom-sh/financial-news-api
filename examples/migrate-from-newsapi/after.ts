const response = await fetch("https://api.gloom.sh/v1/stories?tickers=NVDA&limit=20", { headers: { "x-api-key": process.env.GLOOM_API_KEY! } })
const { data } = (await response.json()) as { data: { lastPublishedAt: string; headline: string; primaryUrl: string }[] }
for (const story of data) console.log(story.lastPublishedAt, story.headline, story.primaryUrl)
