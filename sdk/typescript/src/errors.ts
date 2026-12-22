export class GloomApiError extends Error {
  /** HTTP status, or 0 for a stream or transport error. */
  readonly status: number
  readonly code: string
  readonly reasonCode: string | undefined
  /** Exchange-qualified symbols to send instead, on AMBIGUOUS_TICKER. */
  readonly candidates: string[] | undefined
  readonly docUrl: string | undefined
  readonly requestId: string | undefined
  /** Seconds to wait, from Retry-After or the error body. */
  readonly retryAfter: number | undefined

  constructor(input: {
    status: number
    code: string
    message: string
    reasonCode?: string
    candidates?: string[]
    docUrl?: string
    requestId?: string
    retryAfter?: number
  }) {
    super(input.message)
    this.name = "GloomApiError"
    this.status = input.status
    this.code = input.code
    this.reasonCode = input.reasonCode
    this.candidates = input.candidates
    this.docUrl = input.docUrl
    this.requestId = input.requestId
    this.retryAfter = input.retryAfter
  }
}

/** Reads {"error": {...}} and the flat {"message", "reasonCode"} form. */
export function errorFromBody(status: number, body: unknown, retryAfterHeader?: string | null): GloomApiError {
  const root = isRecord(body) ? body : {}
  const error = isRecord(root.error) ? root.error : root
  const pick = (name: string) => error[name] ?? root[name]
  const text = (name: string) => {
    const value = pick(name)
    return typeof value === "string" ? value : undefined
  }
  const candidates = pick("candidates")
  const retryAfter = Number(retryAfterHeader ?? pick("retryAfter"))
  return new GloomApiError({
    status,
    code: text("code") ?? "http_error",
    message:
      text("message") ??
      (typeof root.error === "string" ? root.error : `Request failed with status ${status}`),
    reasonCode: text("reasonCode"),
    candidates: Array.isArray(candidates) ? candidates.map(String) : undefined,
    docUrl: text("docUrl"),
    requestId: text("requestId"),
    retryAfter: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
