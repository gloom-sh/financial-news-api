import datetime as dt, os, requests

today = dt.date.today()
response = requests.get("https://finnhub.io/api/v1/company-news", params={"symbol": "NVDA", "from": today - dt.timedelta(days=7), "to": today, "token": os.environ["FINNHUB_API_KEY"]}, timeout=30)
for article in response.json():
    print(article["datetime"], article["headline"], article["url"])
