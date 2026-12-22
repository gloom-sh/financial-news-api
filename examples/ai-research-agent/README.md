# Research workflow: News API and MCP

A fixed, inspectable pipeline that produces a JSON brief you can read, store or hand to a model:

1. **Gather**: the last 24 hours of primary-ticker stories, over REST.
2. **Rank**: breaking first, then importance and number of independent sources.
3. **Enrich**: quotes through the Gloom Data MCP server (`market_quotes`).
4. **Report**: one JSON object where every item carries its publisher link, and `gaps` says what is missing.

```bash
export GLOOM_API_KEY=gds_...
bun install && bun examples/ai-research-agent/research.ts NVDA AMD
pip install ./sdk/python && python3 examples/ai-research-agent/research.py NVDA AMD
```

To let an MCP client choose the calls itself, add [`mcp.json`](./mcp.json) to its configuration. Tools are named after endpoint IDs: `news_list` is `GET /v1/stories`. MCP calls cost the same credits as REST. See the [MCP docs](https://gloom.sh/datasets/docs/mcp).

Instruction for the model that reads the brief:

```text
Use only the evidence array. Cite the url for each claim. Report what gaps lists as unknown.
```
