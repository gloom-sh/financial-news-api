# Migrate from Finnhub company news

Three lines change: the request, the list you loop over and the field names. Full files: [`before.py`](./before.py) and [`after.py`](./after.py), [`before.ts`](./before.ts) and [`after.ts`](./after.ts).

```diff
-response = requests.get("https://finnhub.io/api/v1/company-news", params={"symbol": "NVDA", "from": start, "to": end, "token": key})
-for article in response.json():
-    print(article["datetime"], article["headline"], article["url"])
+response = requests.get("https://api.gloom.sh/v1/stories", params={"tickers": "NVDA", "since": start}, headers={"x-api-key": key})
+for story in response.json()["data"]:
+    print(story["lastPublishedAt"], story["headline"], story["primaryUrl"])
```

| Finnhub | Gloom |
| --- | --- |
| `symbol` | `tickers` (several at once, `7203:XTKS` for other venues) |
| `from`, `to` | `since`, `until` |
| top-level array | `data[]`, with `meta.page.nextCursor` |
| `headline` | `headline` |
| `summary` | `summary` |
| `url` | `primaryUrl` |
| `source` | `primaryPublisher` |
| `datetime` (Unix seconds) | `lastPublishedAt` (ISO 8601) |
| `related` | `tickerLinks[]` with `relationType` and `displayTier` |
| `id` (number) | `id` (string) |

One row is one event, not one article, so counts are not comparable line for line. A page holds up to 100 stories: follow the cursor, or use `news.iterate` in the [SDKs](../../sdk).
