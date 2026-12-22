"""Gloom financial news API client."""

from .client import DEFAULT_BASE_URL, AsyncGloomClient, GloomClient, story_to_row, to_dataframe
from .errors import GloomApiError
from .stream import DEFAULT_STREAM_URL
from .types import NewsEvent, Story, TickerLink

__version__ = "0.1.0"

__all__ = [
    "AsyncGloomClient",
    "DEFAULT_BASE_URL",
    "DEFAULT_STREAM_URL",
    "GloomApiError",
    "GloomClient",
    "NewsEvent",
    "Story",
    "TickerLink",
    "story_to_row",
    "to_dataframe",
]
