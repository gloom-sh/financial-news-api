"""Response shapes. Calls return plain dicts with these keys."""

from __future__ import annotations

from typing import Any, Literal, TypedDict


class TickerLink(TypedDict, total=False):
    symbol: str
    exchange: str
    canonicalTicker: str
    relationType: Literal["direct", "parent", "brand", "counterparty", "regulatory", "competitor"]
    displayTier: Literal["primary", "related"]
    confidence: float
    relevanceScore: float
    impactScore: float
    marketCap: float | None
    priceChangePercent: float | None
    sentiment: str | None


class StoryEvent(TypedDict, total=False):
    """What a story reports. New types may be added."""

    type: str
    status: Literal["happened", "scheduled", "proposed", "rumored", "denied", "commentary"] | None
    effect: Literal["positive", "negative", "mixed", "none"] | None
    confidence: int | None


class Breaking(TypedDict, total=False):
    active: bool
    provisional: bool
    kind: str | None
    reason: str | None
    confidence: float | None
    firstDetectedAt: str | None
    confirmedAt: str | None
    lastMeaningfulAt: str | None
    expiresAt: str | None


class Scores(TypedDict, total=False):
    importance: float
    urgency: float
    marketImpact: float
    novelty: float
    confidence: float


class Flags(TypedDict, total=False):
    breaking: bool
    developing: bool
    provisional: bool
    stale: bool


class StoryItem(TypedDict, total=False):
    id: str
    sourceKey: str
    sourceName: str
    title: str
    summary: str | None
    url: str
    publishedAt: str
    hasArticleText: bool


class Story(TypedDict, total=False):
    id: str
    headline: str
    summary: str
    keyFacts: list[str]
    topic: str
    topics: list[str]
    sentiment: Literal["positive", "neutral", "negative"]
    sectors: list[str]
    scope: str
    event: StoryEvent | None
    stage: str | None
    originalSource: str | None
    isins: list[str]
    firstPublishedAt: str
    lastPublishedAt: str
    firstSeenAt: str
    lastSeenAt: str
    primaryUrl: str
    primarySource: str
    primaryPublisher: str
    publishers: list[str]
    sources: list[str]
    scores: Scores
    flags: Flags
    breaking: Breaking
    variantCount: int
    sourceCount: int
    tickerLinks: list[TickerLink]
    version: int | None
    revisedAt: str | None
    items: list[StoryItem]


class StoryChange(TypedDict, total=False):
    """One version of a story, as it was served."""

    id: str
    storyId: str
    version: int
    kind: Literal["new", "revised", "merged"]
    changed: list[str]
    availableAt: str
    mergedInto: str | None
    story: Story | None


class NewsEvent(TypedDict):
    event: Literal["created", "updated", "flash"]
    story: Story
    at: Any


class ApiResponse(TypedDict):
    data: Any
    meta: dict[str, Any]
