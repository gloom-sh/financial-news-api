import os, requests

response = requests.get("https://newsapi.org/v2/everything", params={"q": "NVIDIA", "sortBy": "publishedAt", "pageSize": 20}, headers={"X-Api-Key": os.environ["NEWSAPI_KEY"]}, timeout=30)
for article in response.json()["articles"]:
    print(article["publishedAt"], article["title"], article["url"])
