import { GloomApiError } from "./errors.js"
import type { NewsEvent, NewsFlashEvent, NewsStreamOptions, WebSocketFactory, WebSocketLike } from "./types.js"

/** Close codes that a retry cannot fix: bad key, no access, disabled. */
const FATAL_CLOSE = new Set([4001, 4002, 4003])
/** The server sends a heartbeat every 15 seconds. */
const SILENCE_MS = 45_000
const MAX_BACKOFF_MS = 30_000
const DEDUPE_SIZE = 1_000

interface Connection {
  socket: WebSocketLike | null
  subscribed: boolean
  retired: boolean
  watchdog?: ReturnType<typeof setTimeout>
}

type StreamEvent = NewsEvent | NewsFlashEvent

interface Waiter<Event> {
  resolve: (result: IteratorResult<Event>) => void
  reject: (error: unknown) => void
}

/**
 * Async iterable of live stories. Reconnects with backoff, and on a
 * `restarting` frame opens the replacement before the old socket closes.
 * `close()` or leaving the for-await loop ends it.
 */
export class NewsStream<Event extends StreamEvent = NewsEvent>
  implements AsyncIterableIterator<Event>
{
  readonly #url: string
  readonly #headers: Record<string, string>
  readonly #factory: WebSocketFactory
  readonly #options: NewsStreamOptions
  readonly #queue: Event[] = []
  readonly #waiters: Waiter<Event>[] = []
  readonly #connections = new Set<Connection>()
  readonly #seen = new Set<string>()
  #current: Connection | null = null
  #retryTimer: ReturnType<typeof setTimeout> | undefined
  #delay = 1_000
  #retryAfterMs = 0
  #started = false
  #closed = false
  #failure: unknown

  constructor(
    socket: { url: string; apiKey: string; webSocket: WebSocketFactory },
    options: NewsStreamOptions,
  ) {
    this.#url = socket.url
    this.#headers = { Authorization: `Bearer ${socket.apiKey}` }
    this.#factory = socket.webSocket
    this.#options = options
    if (options.signal?.aborted) this.#closed = true
    else options.signal?.addEventListener("abort", () => this.close(), { once: true })
  }

  [Symbol.asyncIterator](): this {
    return this
  }

  next(): Promise<IteratorResult<Event>> {
    this.#start()
    const value = this.#queue.shift()
    if (value) return Promise.resolve({ value, done: false })
    if (this.#failure) {
      const failure = this.#failure
      this.#failure = undefined
      return Promise.reject(failure)
    }
    if (this.#closed) return Promise.resolve({ value: undefined, done: true })
    return new Promise((resolve, reject) => this.#waiters.push({ resolve, reject }))
  }

  return(): Promise<IteratorResult<Event>> {
    this.close()
    return Promise.resolve({ value: undefined, done: true })
  }

  close(): void {
    if (this.#closed) return
    this.#closed = true
    this.#queue.length = 0
    this.#shutdown()
    for (const waiter of this.#waiters.splice(0)) waiter.resolve({ value: undefined, done: true })
  }

  #start(): void {
    if (this.#started || this.#closed) return
    this.#started = true
    void this.#open()
  }

  #shutdown(): void {
    clearTimeout(this.#retryTimer)
    for (const connection of [...this.#connections]) this.#retire(connection)
    this.#current = null
  }

  #fail(error: unknown): void {
    if (this.#closed) return
    this.#closed = true
    this.#shutdown()
    const [first, ...rest] = this.#waiters.splice(0)
    if (first) first.reject(error)
    else this.#failure = error
    for (const waiter of rest) waiter.resolve({ value: undefined, done: true })
  }

  async #open(): Promise<void> {
    const connection: Connection = { socket: null, subscribed: false, retired: false }
    this.#connections.add(connection)
    this.#current = connection
    this.#watch(connection)
    let socket: WebSocketLike
    try {
      socket = await this.#factory(this.#url, this.#headers)
    } catch (error) {
      if (error instanceof GloomApiError && [401, 402, 403].includes(error.status)) {
        return this.#fail(error)
      }
      this.#report(error)
      return this.#dropped(connection)
    }
    if (connection.retired || this.#closed) return socket.close(1000)
    connection.socket = socket
    socket.onmessage = (event) => this.#message(connection, event.data)
    socket.onclose = (event) => this.#dropped(connection, event.code, event.reason)
    socket.onerror = () => {}
  }

  #message(connection: Connection, data: unknown): void {
    if (connection.retired || this.#closed) return
    this.#watch(connection)
    let frame: any
    try {
      frame = JSON.parse(String(data))
    } catch {
      return
    }
    switch (frame?.type) {
      case "ready":
        this.#options.onStatus?.("ready")
        connection.socket?.send(this.#subscribeMessage())
        break
      case "subscribed":
        connection.subscribed = true
        this.#delay = 1_000
        this.#retryAfterMs = 0
        this.#options.onStatus?.("subscribed")
        // The replacement answers: the restarting stream can go.
        for (const other of [...this.#connections]) if (other !== connection) this.#retire(other)
        break
      case "news":
        this.#emit(frame)
        break
      case "restarting":
        if (connection === this.#current) {
          this.#options.onStatus?.("restarting")
          void this.#open()
        }
        break
      case "error": {
        this.#retryAfterMs = Number(frame.retryAfter ?? 0) * 1_000
        this.#report(
          new GloomApiError({
            status: 0,
            code: String(frame.code ?? "stream_error"),
            message: String(frame.message ?? "The stream reported an error."),
            retryAfter: frame.retryAfter,
          }),
        )
        break
      }
    }
  }

  #emit(frame: { event?: unknown; story?: any; at?: any }): void {
    const { story, at } = frame
    if (!story?.id) return
    const event =
      frame.event === "updated" || frame.event === "flash" ? frame.event : "created"
    // Old and new sockets overlap during a restart.
    const key = [
      event,
      story.id,
      story.version,
      story.event?.type,
      story.headline,
      story.lastSeenAt,
      story.sourceCount,
      story.variantCount,
      story.breaking?.active,
      story.breaking?.confirmedAt,
    ].join("|")
    if (this.#seen.has(key)) return
    this.#seen.add(key)
    if (this.#seen.size > DEDUPE_SIZE) this.#seen.delete(this.#seen.values().next().value as string)
    const value = { event, story, at } as Event
    const waiter = this.#waiters.shift()
    if (waiter) waiter.resolve({ value, done: false })
    else this.#queue.push(value)
  }

  #subscribeMessage(): string {
    const { tickers, breakingOnly, minImportance, events, flash } = this.#options
    const list = typeof tickers === "string" ? tickers.split(",") : tickers
    const types = typeof events === "string" ? events.split(",") : events
    return JSON.stringify({
      type: "subscribe",
      news: {
        ...(list?.length ? { tickers: list } : {}),
        ...(breakingOnly !== undefined ? { breakingOnly } : {}),
        ...(minImportance !== undefined ? { minImportance } : {}),
        ...(types?.length ? { events: types } : {}),
        ...(flash !== undefined ? { flash } : {}),
      },
    })
  }

  #watch(connection: Connection): void {
    clearTimeout(connection.watchdog)
    connection.watchdog = setTimeout(() => this.#dropped(connection, 1006, "silent"), SILENCE_MS)
  }

  #retire(connection: Connection): void {
    if (connection.retired) return
    connection.retired = true
    clearTimeout(connection.watchdog)
    this.#connections.delete(connection)
    connection.socket?.close(1000)
  }

  #dropped(connection: Connection, code?: number, reason?: string): void {
    if (connection.retired || this.#closed) return
    this.#retire(connection)
    // A replaced stream closing is expected; only the current one reconnects.
    if (connection !== this.#current) return
    if (code !== undefined && FATAL_CLOSE.has(code)) {
      return this.#fail(
        new GloomApiError({
          status: 0,
          code: reason || `close_${code}`,
          message: `The stream refused this key (close ${code}${reason ? `, ${reason}` : ""}).`,
        }),
      )
    }
    this.#options.onStatus?.("reconnecting")
    const backoff = this.#delay * (0.5 + Math.random() / 2)
    const wait = code === 1012 ? Math.random() * 1_000 : Math.max(this.#retryAfterMs, backoff)
    this.#delay = code === 1012 ? 1_000 : Math.min(this.#delay * 2, MAX_BACKOFF_MS)
    this.#retryAfterMs = 0
    this.#retryTimer = setTimeout(() => void this.#open(), wait)
  }

  #report(error: unknown): void {
    const failure = error instanceof Error ? error : new Error(String(error))
    if (this.#options.onError) this.#options.onError(failure)
    else console.warn(`gloom stream: ${failure.message}`)
  }
}
