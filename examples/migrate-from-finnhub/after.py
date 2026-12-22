import datetime as dt, os, requests

today = dt.date.today()
response = requests.get("https://api.gloom.sh/v1/stories", params={"tickers": "NVDA", "since": today - dt.timedelta(days=7), "limit": 100}, headers={"x-api-key": os.environ["GLOOM_API_KEY"]}, timeout=30)
for story in response.json()["data"]:
    print(story["lastPublishedAt"], story["headline"], story["primaryUrl"])
