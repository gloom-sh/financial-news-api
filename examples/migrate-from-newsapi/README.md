# Migrate from NewsAPI.org

Three lines change: the request, the list you loop over and the field names. Full files: [`before.py`](./before.py) and [`after.py`](./after.py), [`before.ts`](./before.ts) and [`after.ts`](./after.ts).

```diff
-response = requests.get("https://newsapi.org/v2/everything", params={"q": "NVIDIA"}, headers={"X-Api-Key": key})
-for article in response.json()["articles"]:
-    print(article["publishedAt"], article["title"], article["url"])
+response = requests.get("https://api.gloom.sh/v1/stories", params={"tickers": "NVDA"}, headers={"x-api-key": key})
+for story in response.json()["data"]:
+    print(story["lastPublishedAt"], story["headline"], story["primaryUrl"])
```

| NewsAPI.org | Gloom |
| --- | --- |
| `q` (keywords) | `tickers` for a company, `query` for keywords |
| `from`, `to` | `since`, `until` (compare `lastSeenAt`) |
| `sources`, `excludeDomains` | `sources`, `excludeSources` (keys from `/v1/stories/sources`) |
| `pageSize`, `page` | `limit`, `cursor` |
| `articles[]` | `data[]` |
| `title` | `headline` |
| `description` | `summary` |
| `url` | `primaryUrl` |
| `source.name` | `primaryPublisher` |
| `publishedAt` | `lastPublishedAt` |

What behaves differently:

- One row is one event. Reports of it are merged: see `sourceCount`, `variantCount` and `items` on `GET /v1/stories/{id}`.
- Coverage is market news. It is not a general news search.
- There is no `content` field. Link to the publisher.
