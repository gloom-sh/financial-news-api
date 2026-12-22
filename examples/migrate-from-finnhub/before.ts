const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10)
const response = await fetch(`https://finnhub.io/api/v1/company-news?symbol=NVDA&from=${day(7)}&to=${day(0)}`, { headers: { "x-finnhub-token": process.env.FINNHUB_API_KEY! } })
const articles = (await response.json()) as { datetime: number; headline: string; url: string }[]
for (const article of articles) console.log(new Date(article.datetime * 1000).toISOString(), article.headline, article.url)
