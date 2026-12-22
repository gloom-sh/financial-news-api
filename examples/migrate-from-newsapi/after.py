import os, requests

response = requests.get("https://api.gloom.sh/v1/stories", params={"tickers": "NVDA", "limit": 20}, headers={"x-api-key": os.environ["GLOOM_API_KEY"]}, timeout=30)
for story in response.json()["data"]:
    print(story["lastPublishedAt"], story["headline"], story["primaryUrl"])
