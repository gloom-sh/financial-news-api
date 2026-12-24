"""Gloom financial news API client."""

from importlib.metadata import PackageNotFoundError, version

from .client import DEFAULT_BASE_URL, AsyncGloomClient, GloomClient, story_to_row, to_dataframe
from .errors import GloomApiError
from .stream import DEFAULT_STREAM_URL
from .types import NewsEvent, Story, StoryChange, StoryEvent, TickerLink

try:
    __version__ = version("gloom-data")
except PackageNotFoundError:
    __version__ = "0.2.0"

__all__ = [
    "AsyncGloomClient",
    "DEFAULT_BASE_URL",
    "DEFAULT_STREAM_URL",
    "GloomApiError",
    "GloomClient",
    "NewsEvent",
    "Story",
    "StoryChange",
    "StoryEvent",
    "TickerLink",
    "story_to_row",
    "to_dataframe",
]
