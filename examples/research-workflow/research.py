"""A research workflow with fixed steps: gather stories (REST), rank them,
add quotes (MCP), and print one JSON brief with a source link per claim.

Usage: python3 research.py NVDA AMD
"""

import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone

import httpx

from gloom import GloomApiError, GloomClient

MCP_URL = "https://api.gloom.sh/v1/datasets/mcp"


def call_tool(name, arguments):
    response = httpx.post(
        MCP_URL,
        headers={
            "Authorization": f"Bearer {os.environ['GLOOM_API_KEY']}",
            "Accept": "application/json, text/event-stream",
        },
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {"name": name, "arguments": arguments},
        },
        timeout=30,
    )
    if response.status_code >= 400:
        raise RuntimeError(f"MCP {response.status_code}: {response.text[:300]}")
    text = response.text
    if not text.startswith("{"):
        match = re.search(r"^data: (.*)$", text, re.MULTILINE)
        text = match.group(1) if match else "{}"
    message = json.loads(text)
    if "error" in message:
        raise RuntimeError(message["error"]["message"])
    result = message["result"]
    content = (result.get("content") or [{}])[0].get("text", "")
    if result.get("isError"):
        raise RuntimeError(content)
    return result.get("structuredContent") or json.loads(content)


def score(story):
    active = (story.get("breaking") or {}).get("active")
    importance = (story.get("scores") or {}).get("importance", 0)
    return (100 if active else 0) + importance + min(story.get("sourceCount", 1), 10) * 3


def evidence_row(story):
    breaking = story.get("breaking") or {}
    return {
        "storyId": story["id"],
        "headline": story["headline"],
        "keyFacts": story.get("keyFacts", []),
        "sentiment": story.get("sentiment"),
        "sourceCount": story.get("sourceCount"),
        "breaking": breaking.get("reason") if breaking.get("active") else None,
        "tickers": [
            {"symbol": link["symbol"], "relation": link["relationType"]}
            for link in story.get("tickerLinks", [])
        ],
        "publisher": story.get("primaryPublisher"),
        "url": story.get("primaryUrl"),
        "publishedAt": story.get("lastPublishedAt"),
    }


def main():
    tickers = [value.upper() for value in sys.argv[1:]] or ["NVDA"]
    since = datetime.now(timezone.utc) - timedelta(hours=24)
    stories, gaps = {}, []

    # 1. Gather: one primary-ticker query per symbol.
    with GloomClient() as client:
        for ticker in tickers:
            found = list(
                client.news.iter(
                    tickers=ticker, ticker_tier="primary", since=since, limit=50, max_items=50
                )
            )
            stories.update((story["id"], story) for story in found)
            if not found:
                gaps.append(f"No stories for {ticker} in the last 24 hours.")

    # 2. Rank: breaking, then importance and independent sources.
    ranked = sorted(stories.values(), key=score, reverse=True)[:8]

    # 3. Enrich through MCP. A plan without quotes still produces a brief.
    quotes = None
    try:
        quotes = call_tool("market_quotes", {"symbols": ",".join(tickers)})
    except (RuntimeError, httpx.HTTPError, ValueError) as error:
        gaps.append(f"Quotes unavailable: {str(error)[:200]}")

    brief = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "tickers": tickers,
        "evidence": [evidence_row(story) for story in ranked],
        "quotes": quotes,
        "gaps": gaps,
    }
    print(json.dumps(brief, indent=2))


if __name__ == "__main__":
    try:
        main()
    except GloomApiError as error:
        raise SystemExit(f"{error.status} {error.code}: {error.message}")
