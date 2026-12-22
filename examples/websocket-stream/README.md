# Terminal wire

Breaking stories as they arrive, with reconnect and restart handoff handled by the SDK.

```bash
export GLOOM_API_KEY=gds_...

# TypeScript, from the repository root
bun install && bun examples/websocket-stream/wire.ts NVDA AAPL

# Python
pip install "./sdk/python[stream]" && python3 examples/websocket-stream/wire.py NVDA AAPL
```

No arguments means every ticker your plan covers. `ALL=1` also prints stories that are not breaking.

The frames, without an SDK:

```jsonc
// server
{"type": "ready"}
// client
{"type": "subscribe", "news": {"tickers": ["NVDA"], "breakingOnly": true, "minImportance": 60}}
// server
{"type": "subscribed"}
{"type": "news", "event": "created", "story": {"id": "...", "headline": "..."}, "at": "..."}
{"type": "restarting", "closeAt": 1795470060000}   // open a replacement before this time
```
