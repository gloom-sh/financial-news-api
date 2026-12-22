from __future__ import annotations

from typing import Any


class GloomApiError(Exception):
    """An API or stream error. status is 0 for stream errors."""

    def __init__(
        self,
        message: str,
        *,
        status: int = 0,
        code: str = "http_error",
        reason_code: str | None = None,
        candidates: list[str] | None = None,
        doc_url: str | None = None,
        request_id: str | None = None,
        retry_after: float | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code
        self.reason_code = reason_code
        self.candidates = candidates
        self.doc_url = doc_url
        self.request_id = request_id
        self.retry_after = retry_after


def error_from_body(status: int, body: Any, retry_after_header: str | None = None) -> GloomApiError:
    """Reads {"error": {...}} and the flat {"message", "reasonCode"} form."""
    root = body if isinstance(body, dict) else {}
    nested = root.get("error")
    error = nested if isinstance(nested, dict) else root

    def pick(name: str) -> Any:
        value = error.get(name)
        return root.get(name) if value is None else value

    try:
        retry_after = float(retry_after_header or pick("retryAfter") or 0) or None
    except (TypeError, ValueError):
        retry_after = None
    message = pick("message") or (nested if isinstance(nested, str) else None)
    candidates = pick("candidates")
    return GloomApiError(
        message or f"Request failed with status {status}",
        status=status,
        code=pick("code") or "http_error",
        reason_code=pick("reasonCode"),
        candidates=list(candidates) if isinstance(candidates, list) else None,
        doc_url=pick("docUrl"),
        request_id=pick("requestId"),
        retry_after=retry_after,
    )
