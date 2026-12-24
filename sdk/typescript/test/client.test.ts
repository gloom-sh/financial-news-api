import { describe, expect, test } from "bun:test"
import { GloomApiError, GloomClient, type Story, type WebSocketLike } from "../src/index.js"

const story = (id: string, extra: Partial<Story> = {}) =>
  ({ id, headline: id, lastSeenAt: "2026-12-01T00:00:00.000Z", sourceCount: 1, variantCount: 1, ...extra }) as Story

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers })

function client(respond: (url: URL, init: RequestInit) => Response) {
  const calls: URL[] = []
  const gloom = new GloomClient({
    apiKey: "gds_test",
    fetch: (async (input: string, init: RequestInit) => {
      const url = new URL(input)
      calls.push(url)
      return respond(url, init)
    }),
  })
  return { gloom, calls }
}

describe("REST", () => {
  test("list sends the key and encodes every filter", async () => {
    let headers: any
    const { gloom, calls } = client((_url, init) => {
      headers = init.headers
      return json({ data: [story("a")], meta: { page: { nextCursor: null } } })
    })
    const response = await gloom.news.list({
      tickers: ["NVDA", "AAPL"],
      tickerTier: "primary",
      tickerRelations: ["direct", "parent"],
      breaking: true,
      minImportance: 70,
      since: new Date("2026-12-01T00:00:00.000Z"),
      query: "export rules",
      cursor: undefined,
    })
    expect(response.data[0]!.id).toBe("a")
    expect(headers.authorization).toBe("Bearer gds_test")
    expect(calls[0]!.origin + calls[0]!.pathname).toBe("https://api.gloom.sh/v1/stories")
    expect(Object.fromEntries(calls[0]!.searchParams)).toEqual({
      tickers: "NVDA,AAPL",
      tickerTier: "primary",
      tickerRelations: "direct,parent",
      breaking: "true",
      minImportance: "70",
      since: "2026-12-01T00:00:00.000Z",
      query: "export rules",
    })
  })

  test("iterate follows meta.page.nextCursor and stops at maxItems", async () => {
    const respond = (url: URL) =>
      url.searchParams.get("cursor") === "p2"
        ? json({ data: [story("c"), story("d")], meta: { page: { nextCursor: null } } })
        : json({ data: [story("a"), story("b")], meta: { page: { nextCursor: "p2" } } })

    const all = client(respond)
    const ids: string[] = []
    for await (const item of all.gloom.news.iterate()) ids.push(item.id)
    expect(ids).toEqual(["a", "b", "c", "d"])
    expect(all.calls).toHaveLength(2)

    const capped = client(respond)
    const first: string[] = []
    for await (const item of capped.gloom.news.iterate({ maxItems: 2 })) first.push(item.id)
    expect(first).toEqual(["a", "b"])
    expect(capped.calls).toHaveLength(1)
  })

  test("iterateChanges follows meta.cursor to the newest version", async () => {
    const { gloom, calls } = client((url) => {
      const cursor = Number(url.searchParams.get("cursor") ?? 0)
      const data = cursor < 2 ? [{ id: String(cursor + 1), version: 1 }] : []
      return json({ data, meta: { page: null, cursor: String(Math.min(cursor + 1, 2)) } })
    })
    const ids: string[] = []
    let last = ""
    const since = new Date("2026-12-24T00:00:00Z")
    for await (const change of gloom.news.iterateChanges({ since, onCursor: (next) => (last = next) }))
      ids.push(change.id)
    expect(ids).toEqual(["1", "2"])
    expect(last).toBe("2")
    expect(calls[0]!.pathname).toBe("/v1/stories/changes")
  })

  test("routes", async () => {
    const { gloom, calls } = client(() => json({ data: [], meta: { page: null } }))
    await gloom.news.get("a/b")
    await gloom.news.sources()
    await gloom.news.facets()
    await gloom.filings.events({ symbols: "AAPL" })
    await gloom.market.quotes({ symbols: ["AAPL", "NVDA"] })
    await gloom.request("/v1/filings", { forms: "8-K" })
    expect(calls.map((url) => url.pathname)).toEqual([
      "/v1/stories/a%2Fb",
      "/v1/stories/sources",
      "/v1/stories/facets",
      "/v1/filing-events",
      "/v1/market/quotes",
      "/v1/filings",
    ])
  })

  test("errors carry code, reasonCode, candidates, docUrl and retryAfter", async () => {
    const { gloom } = client(() =>
      json(
        {
          error: {
            type: "invalid_request",
            code: "invalid_params",
            message: "SAN is ambiguous.",
            reasonCode: "AMBIGUOUS_TICKER",
            candidates: ["SAN:BME", "SAN:EPA"],
            docUrl: "https://gloom.sh/datasets/docs/errors#invalid_params",
          },
        },
        400,
        { "retry-after": "7" },
      ),
    )
    const error = (await gloom.news.list({ tickers: "SAN" }).catch((e) => e)) as GloomApiError
    expect(error).toBeInstanceOf(GloomApiError)
    expect(error).toMatchObject({
      status: 400,
      code: "invalid_params",
      message: "SAN is ambiguous.",
      reasonCode: "AMBIGUOUS_TICKER",
      candidates: ["SAN:BME", "SAN:EPA"],
      docUrl: "https://gloom.sh/datasets/docs/errors#invalid_params",
      retryAfter: 7,
    })
  })

  test("a non-JSON failure still raises GloomApiError", async () => {
    const { gloom } = client(() => new Response("bad gateway", { status: 502 }))
    await expect(gloom.news.list()).rejects.toMatchObject({ status: 502, code: "http_error" })
  })
})

class MockSocket implements WebSocketLike {
  sent: any[] = []
  closed = false
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: ((event: { code: number; reason: string }) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  constructor(readonly headers: Record<string, string>) {}
  send(data: string) {
    this.sent.push(JSON.parse(data))
  }
  close() {
    this.closed = true
  }
  frame(frame: object) {
    this.onmessage?.({ data: JSON.stringify(frame) })
  }
}

function streaming() {
  const sockets: MockSocket[] = []
  const gloom = new GloomClient({
    apiKey: "gds_test",
    webSocket: (_url, headers) => {
      const socket = new MockSocket(headers)
      sockets.push(socket)
      return socket
    },
  })
  return { gloom, sockets }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
const news = (id: string) => ({ type: "news", event: "created", story: story(id), at: "2026-12-01T00:00:01.000Z" })

describe("stream", () => {
  test("subscribes after ready and yields stories", async () => {
    const { gloom, sockets } = streaming()
    const stream = gloom.news.stream({
      tickers: ["NVDA"],
      breakingOnly: true,
      minImportance: 60,
      events: "guidance_raised",
      flash: true,
    })
    const first = stream.next()
    await tick()
    expect(sockets[0]!.headers).toEqual({ Authorization: "Bearer gds_test" })
    expect(sockets[0]!.sent).toEqual([])
    sockets[0]!.frame({ type: "ready" })
    expect(sockets[0]!.sent).toEqual([
      {
        type: "subscribe",
        news: {
          tickers: ["NVDA"],
          breakingOnly: true,
          minImportance: 60,
          events: ["guidance_raised"],
          flash: true,
        },
      },
    ])
    sockets[0]!.frame({ type: "subscribed" })
    sockets[0]!.frame(news("a"))
    expect((await first).value).toMatchObject({ event: "created", story: { id: "a" } })
    sockets[0]!.frame({ ...news("f"), event: "flash" })
    expect((await stream.next()).value).toMatchObject({ event: "flash", story: { id: "f" } })
    // A revision that adds no source is still an update; the same frame twice is one.
    for (const version of [1, 2, 2, 3])
      sockets[0]!.frame({ ...news("a"), event: "updated", story: { ...story("a"), version } })
    const versions: unknown[] = []
    for (let index = 0; index < 3; index += 1) {
      const { value } = await stream.next()
      if (value?.event === "updated") versions.push(value.story.version)
    }
    expect(versions).toEqual([1, 2, 3])
    stream.close()
    expect(sockets[0]!.closed).toBe(true)
    expect((await stream.next()).done).toBe(true)
  })

  test("restarting hands off without loss or duplicates", async () => {
    const { gloom, sockets } = streaming()
    const stream = gloom.news.stream()
    const received: string[] = []
    const consume = (async () => {
      for await (const { story } of stream) {
        received.push(story.id)
        if (received.length === 3) break
      }
    })()
    await tick()
    const old = sockets[0]!
    old.frame({ type: "ready" })
    old.frame({ type: "subscribed" })
    old.frame({ type: "restarting", closeAt: Date.now() + 10_000 })
    await tick()
    const next = sockets[1]!
    old.frame(news("a"))
    expect(old.closed).toBe(false)
    next.frame({ type: "ready" })
    next.frame({ type: "subscribed" })
    expect(old.closed).toBe(true)
    next.frame(news("a"))
    next.frame(news("b"))
    next.frame(news("c"))
    await consume
    expect(received).toEqual(["a", "b", "c"])
    expect(next.closed).toBe(true)
    expect(sockets).toHaveLength(2)
  })

  test("reconnects after a dropped connection", async () => {
    const { gloom, sockets } = streaming()
    const stream = gloom.news.stream()
    const first = stream.next()
    await tick()
    sockets[0]!.onclose?.({ code: 1012, reason: "restart" })
    await new Promise((resolve) => setTimeout(resolve, 1_100))
    expect(sockets).toHaveLength(2)
    sockets[1]!.frame({ type: "ready" })
    sockets[1]!.frame(news("a"))
    expect((await first).value?.story.id).toBe("a")
    stream.close()
  })

  test("a refused key ends the stream with an error", async () => {
    const { gloom, sockets } = streaming()
    const stream = gloom.news.stream()
    const first = stream.next()
    await tick()
    sockets[0]!.onclose?.({ code: 4001, reason: "invalid_key" })
    await expect(first).rejects.toMatchObject({ name: "GloomApiError", code: "invalid_key" })
    expect((await stream.next()).done).toBe(true)
    expect(sockets).toHaveLength(1)
  })

  test("error frames reach onError", async () => {
    const { gloom, sockets } = streaming()
    const errors: Error[] = []
    const stream = gloom.news.stream({ onError: (error) => errors.push(error) })
    void stream.next()
    await tick()
    sockets[0]!.frame({ type: "error", code: "symbol_invalid", message: "Unknown symbol." })
    expect(errors[0]).toMatchObject({ code: "symbol_invalid" })
    stream.close()
  })
})
