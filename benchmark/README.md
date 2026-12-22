# Financial news API benchmark

Compares news APIs on your tickers with your keys. Every vendor, Gloom included, goes through the same rules, and all of them are in [`metrics.ts`](./metrics.ts).

```bash
bun install
export GLOOM_API_KEY=gds_...
export FINNHUB_API_KEY=...        # optional, like the rest
bun benchmark/run.ts --tickers AAPL,NVDA,TSLA,MSFT,AMZN --hours 24
bun benchmark/run.ts --watch 30m --interval 60s
```

| Vendor | Variable |
| --- | --- |
| Gloom | `GLOOM_API_KEY` |
| Finnhub | `FINNHUB_API_KEY` |
| NewsAPI.org | `NEWSAPI_KEY` |
| Marketaux | `MARKETAUX_API_KEY` |
| Massive | `MASSIVE_API_KEY` |
| Alpha Vantage | `ALPHAVANTAGE_API_KEY` |
| Tiingo | `TIINGO_API_KEY` |

Output: a Markdown table on stdout, plus `benchmark/out/report.md` and `report.json`.

## Metrics

| Column | Definition |
| --- | --- |
| Items | Rows returned in the window, first page per ticker (up to the vendor's page limit) |
| Unique events | Items after clustering headlines per ticker: Jaccard word overlap of 0.5 or more, within 48 hours |
| Items per event | Items divided by unique events. 1.00 means no duplicates |
| Noise share | Headlines matching a listicle, recap or holdings-filing rule in `NOISE_RULES` |
| Named in headline | Headlines that name the ticker or company |
| Vendor marks primary | Items the vendor's own data marks as mainly about the ticker (`n/a` if it has no such field) |
| Reports merged | Reports the vendor says it folded into its items |

## Watch mode

`--watch` polls every vendor and records when each first showed a new headline. Only events that two or more vendors showed during the watch are compared. The resolution is the poll interval, and vendors are polled from your machine, so treat differences smaller than the interval as ties.

## Limits of the method

- Word overlap misses rewrites that share few words and can merge two similar announcements.
- The noise rules read English headlines only.
- Free tiers differ: some delay articles, cap page size or limit requests per day. A `*` marks a capped or failed read.
- NewsAPI.org has no ticker field, so it is queried by symbol and company name.

Check each vendor's terms before you publish results.

```bash
bun test benchmark
```
