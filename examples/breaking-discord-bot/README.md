# Breaking news Discord bot

Subscribes to `wss://api.gloom.sh/v1/datasets/stream` with `breakingOnly: true` and posts one embed per story: ticker pills, a merged-source count, key facts and a link to the publisher.

```bash
export GLOOM_API_KEY=gds_...
export DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/...
docker compose up -d --build               # TypeScript
BOT_LANG=python docker compose up -d --build
```

Without Docker, from the repository root:

```bash
bun install && bun examples/breaking-discord-bot/typescript/bot.ts
pip install "./sdk/python[stream]" && python3 examples/breaking-discord-bot/python/bot.py
```

| Variable | Required | Notes |
| --- | --- | --- |
| `GLOOM_API_KEY` | yes | [Create a key](https://gloom.sh/datasets/console) |
| `DISCORD_WEBHOOK_URL` | yes | Channel settings, Integrations, Webhooks |
| `TICKERS` | no | `NVDA,AAPL`. Empty means every ticker your plan covers |

A channel that other people read shows headlines outside your own business. News Display covers headlines in your app or website: check which [plan](https://gloom.sh/datasets/pricing) fits your server before you invite others.
