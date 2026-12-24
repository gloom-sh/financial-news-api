import { errorFromBody, GloomApiError } from "./errors.js"
import { NewsStream } from "./stream.js"
import type {
  ApiResponse,
  FetchLike,
  FilingEventsParams,
  GloomClientOptions,
  NewsFacets,
  NewsChangesParams,
  NewsEvent,
  NewsFlashEvent,
  NewsListParams,
  NewsSource,
  NewsStreamOptions,
  Query,
  QuoteParams,
  Story,
  StoryChange,
  WebSocketFactory,
  WebSocketLike,
} from "./types.js"

export const DEFAULT_BASE_URL = "https://api.gloom.sh/v1"
export const DEFAULT_STREAM_URL = "wss://api.gloom.sh/v1/datasets/stream"

export class GloomClient {
  readonly news: NewsResource
  readonly filings: FilingsResource
  readonly market: MarketResource

  readonly #apiKey: string
  readonly #baseUrl: string
  readonly #fetch: FetchLike
  readonly #timeoutMs: number

  constructor(options: GloomClientOptions = {}) {
    const apiKey = options.apiKey ?? envKey()
    if (!apiKey) {
      throw new GloomApiError({
        status: 0,
        code: "missing_key",
        message: "Set GLOOM_API_KEY or pass apiKey. Keys: https://gloom.sh/datasets/console",
      })
    }
    this.#apiKey = apiKey
    this.#baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "")
    this.#fetch = options.fetch ?? ((input, init) => fetch(input, init))
    this.#timeoutMs = options.timeoutMs ?? 30_000
    this.news = new NewsResource(this, {
      url: options.streamUrl ?? DEFAULT_STREAM_URL,
      apiKey,
      webSocket: options.webSocket ?? runtimeWebSocket,
    })
    this.filings = new FilingsResource(this)
    this.market = new MarketResource(this)
  }

  /** Any GET route on any Gloom Data band: request("/filings", { symbols: "AAPL" }). */
  async request<T = ApiResponse<unknown>>(
    path: string,
    query: Query = {},
    init: { signal?: AbortSignal } = {},
  ): Promise<T> {
    const url = new URL(this.#baseUrl + "/" + path.replace(/^\/+/, "").replace(/^v1\//, ""))
    for (const [name, value] of Object.entries(query)) {
      if (value === undefined || value === null) continue
      if (Array.isArray(value)) {
        if (value.length) url.searchParams.set(name, value.join(","))
      } else {
        url.searchParams.set(name, value instanceof Date ? value.toISOString() : String(value))
      }
    }
    const timeout = AbortSignal.timeout(this.#timeoutMs)
    const response = await this.#fetch(url.toString(), {
      method: "GET",
      headers: { authorization: `Bearer ${this.#apiKey}`, accept: "application/json" },
      signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
    })
    const text = await response.text()
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      body = undefined
    }
    if (!response.ok) throw errorFromBody(response.status, body, response.headers.get("retry-after"))
    if (body === undefined) {
      throw new GloomApiError({
        status: response.status,
        code: "invalid_response",
        message: "The response was not JSON.",
      })
    }
    return body as T
  }
}

class NewsResource {
  constructor(
    private readonly client: GloomClient,
    private readonly socket: { url: string; apiKey: string; webSocket: WebSocketFactory },
  ) {}

  list(params: NewsListParams = {}): Promise<ApiResponse<Story[]>> {
    return this.client.request("/stories", { ...params } as Query)
  }

  /**
   * Yields stories across pages. Each page is one billed call, so set
   * maxItems unless you want the whole result.
   */
  async *iterate(
    params: NewsListParams & { maxItems?: number } = {},
  ): AsyncGenerator<Story, void, undefined> {
    const { maxItems = Infinity, ...query } = params
    let cursor = query.cursor
    let yielded = 0
    const seen = new Set<string>()
    while (yielded < maxItems) {
      const page = await this.list({ ...query, cursor })
      for (const story of page.data) {
        yield story
        if (++yielded >= maxItems) return
      }
      const next = page.meta.page?.nextCursor
      if (!next || seen.has(next)) return
      seen.add(next)
      cursor = next
    }
  }

  get(storyId: string): Promise<ApiResponse<Story>> {
    return this.client.request(`/stories/${encodeURIComponent(storyId)}`)
  }

  /** Every version of a story as it was served, oldest first. */
  changes(params: NewsChangesParams): Promise<ApiResponse<StoryChange[]>> {
    return this.client.request("/stories/changes", { ...params } as unknown as Query)
  }

  /**
   * Yields versions until the newest one. Each page is one billed call. Keep
   * the cursor of the last page (onCursor) to go on from there later.
   */
  async *iterateChanges(
    params: NewsChangesParams & { onCursor?: (cursor: string) => void },
  ): AsyncGenerator<StoryChange, void, undefined> {
    const { onCursor, ...query } = params
    let cursor = query.cursor
    while (true) {
      const page = await this.changes({ ...query, cursor })
      yield* page.data
      const next = page.meta.cursor
      if (next) onCursor?.(next)
      if (!next || next === cursor || !page.data.length) return
      cursor = next
    }
  }

  sources(): Promise<ApiResponse<NewsSource[]>> {
    return this.client.request("/stories/sources")
  }

  facets(): Promise<ApiResponse<NewsFacets>> {
    return this.client.request("/stories/facets")
  }

  /** Live stories. Server runtimes only: browsers cannot send the key header. */
  stream(options: NewsStreamOptions & { flash: true }): NewsStream<NewsEvent | NewsFlashEvent>
  stream(options?: NewsStreamOptions): NewsStream
  stream(options: NewsStreamOptions = {}): NewsStream<any> {
    return new NewsStream(this.socket, options)
  }
}

class FilingsResource {
  constructor(private readonly client: GloomClient) {}

  events<T = Record<string, unknown>>(params: FilingEventsParams = {}): Promise<ApiResponse<T[]>> {
    return this.client.request("/filing-events", { ...params } as Query)
  }
}

class MarketResource {
  constructor(private readonly client: GloomClient) {}

  quotes<T = Record<string, unknown>>(params: QuoteParams): Promise<ApiResponse<T[]>> {
    return this.client.request("/market/quotes", { ...params } as Query)
  }
}

function envKey(): string | undefined {
  const scope = globalThis as { process?: { env?: Record<string, string | undefined> } }
  try {
    return scope.process?.env?.GLOOM_API_KEY
  } catch {
    return undefined
  }
}

/**
 * Node, Bun and Deno take headers as the second WebSocket argument.
 * Cloudflare Workers open an authenticated socket through fetch instead.
 */
const runtimeWebSocket: WebSocketFactory = async (url, headers) => {
  const scope = globalThis as unknown as { WebSocketPair?: unknown; WebSocket?: unknown }
  if (scope.WebSocketPair) {
    const response = (await fetch(url.replace(/^ws/, "http"), {
      headers: { ...headers, upgrade: "websocket" },
    })) as Response & { webSocket?: (WebSocketLike & { accept(): void }) | null }
    const socket = response.webSocket
    if (!socket) throw errorFromBody(response.status, await response.json().catch(() => undefined))
    // Workers sockets use addEventListener until accepted; adapt to on* handlers.
    const events = socket as unknown as {
      addEventListener(type: string, listener: (event: any) => void): void
    }
    const adapter: WebSocketLike = {
      send: (data) => socket.send(data),
      close: (code, reason) => socket.close(code, reason),
      onmessage: null,
      onclose: null,
      onerror: null,
    }
    events.addEventListener("message", (event) => adapter.onmessage?.(event))
    events.addEventListener("close", (event) => adapter.onclose?.(event))
    events.addEventListener("error", (event) => adapter.onerror?.(event))
    socket.accept()
    return adapter
  }
  const Socket = scope.WebSocket as
    | (new (url: string, init: { headers: Record<string, string> }) => WebSocketLike)
    | undefined
  if (!Socket) {
    throw new GloomApiError({
      status: 0,
      code: "no_websocket",
      message: "This runtime has no global WebSocket. Use Node 22+, Bun or Deno.",
    })
  }
  return new Socket(url, { headers })
}
