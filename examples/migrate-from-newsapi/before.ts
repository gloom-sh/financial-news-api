const response = await fetch("https://newsapi.org/v2/everything?q=NVIDIA&sortBy=publishedAt&pageSize=20", { headers: { "x-api-key": process.env.NEWSAPI_KEY! } })
const { articles } = (await response.json()) as { articles: { publishedAt: string; title: string; url: string }[] }
for (const article of articles) console.log(article.publishedAt, article.title, article.url)
