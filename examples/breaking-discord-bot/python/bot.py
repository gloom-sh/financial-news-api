"""Post breaking stories to a Discord channel webhook."""

import asyncio
import json
import os
import urllib.error
import urllib.request
from collections import OrderedDict

from gloom import AsyncGloomClient

WEBHOOK = os.environ.get("DISCORD_WEBHOOK_URL", "")
# TICKERS is optional. Free sandbox keys cover AAPL, MSFT, NVDA, AMZN, GOOGL,
# META, TSLA, AMD, NFLX and JPM.
TICKERS = [t.strip() for t in os.environ.get("TICKERS", "").split(",") if t.strip()]
COLORS = {"positive": 0x2EA043, "neutral": 0x8B949E, "negative": 0xF85149}


def clip(text, limit):
    return text if len(text) <= limit else text[: limit - 3] + "..."


def embed(story):
    links = sorted(story.get("tickerLinks") or [], key=lambda l: l.get("displayTier") != "primary")
    pills = " ".join(f"`{link['symbol']}`" for link in links[:6])
    count = story.get("sourceCount") or 1
    merged = f"**Merged from {count} sources**" if count > 1 else "1 source"
    facts = "\n".join(f"• {fact}" for fact in (story.get("keyFacts") or [])[:5])
    url = story.get("primaryUrl") or ""
    url = url if url.startswith(("http://", "https://")) else None
    publisher = story.get("primaryPublisher") or "publisher"
    body = [
        "  ·  ".join(part for part in (pills, merged) if part),
        facts or story.get("summary") or "",
        f"[Read at {publisher}](<{url}>)" if url else "",
    ]
    reason = (story.get("breaking") or {}).get("reason")
    result = {
        "title": clip(story["headline"], 256),
        "color": COLORS.get(story.get("sentiment"), COLORS["neutral"]),
        "description": clip("\n\n".join(part for part in body if part), 4000),
        "footer": {"text": " · ".join(p for p in (publisher, reason) if p)[:200]},
        "timestamp": story.get("lastPublishedAt"),
    }
    if url:
        result["url"] = url
    return result


async def post(story):
    payload = json.dumps({"embeds": [embed(story)], "allowed_mentions": {"parse": []}}).encode()
    request = urllib.request.Request(
        WEBHOOK,
        data=payload,
        headers={"Content-Type": "application/json", "User-Agent": "gloom-breaking-bot/0.1"},
    )
    for _ in range(3):
        try:
            response = await asyncio.to_thread(urllib.request.urlopen, request, timeout=15)
            response.close()
            return True
        except urllib.error.HTTPError as error:
            if error.code != 429:
                print(f"Discord {error.code}: {error.read().decode(errors='replace')}")
                return False
            await asyncio.sleep(float(error.headers.get("Retry-After") or 1))
    return False


async def main():
    if not WEBHOOK:
        raise SystemExit("Set DISCORD_WEBHOOK_URL (Channel settings, Integrations, Webhooks).")
    posted = OrderedDict()
    async with AsyncGloomClient() as client:
        stream = client.news.stream(
            tickers=TICKERS or None,
            breaking_only=True,
            on_status=lambda status: print(f"stream {status}", flush=True),
        )
        async for event in stream:
            story = event["story"]
            if story["id"] in posted:
                continue
            posted[story["id"]] = None
            if len(posted) > 5000:
                posted.popitem(last=False)
            try:
                if await post(story):
                    print(f"posted {story['headline']}", flush=True)
            except OSError as error:
                print(f"post failed: {error}", flush=True)


if __name__ == "__main__":
    asyncio.run(main())
