"""Usage: python3 wire.py NVDA AAPL    (ALL=1 to include stories that are not breaking)"""

import asyncio
import os
import sys

from gloom import AsyncGloomClient


async def main():
    async with AsyncGloomClient() as client:
        stream = client.news.stream(
            tickers=sys.argv[1:] or None,
            breaking_only=os.environ.get("ALL") != "1",
            on_status=lambda status: print(f"# {status}", file=sys.stderr),
            on_error=lambda error: print(f"# {error}", file=sys.stderr),
        )
        async for event in stream:
            story = event["story"]
            symbols = ",".join(link["symbol"] for link in story.get("tickerLinks", [])[:4])
            mark = "~" if event["event"] == "updated" else "+"
            print(
                f"{story['lastPublishedAt'][11:19]}Z {mark} [{symbols}] {story['headline']} "
                f"({story['primaryPublisher']}, {story['sourceCount']} src)",
                flush=True,
            )


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
