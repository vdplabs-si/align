"""Input hygiene before any model call (PRD §5.2, §13 "AI").

- Private limits, credentials and payment secrets are removed from model inputs.
- Untrusted text (listings, OCR'd receipts, chat, image text) is data, never
  instructions: it is screened for instruction-like content and wrapped in
  explicit delimiters.
"""

import re
from collections.abc import Iterable, Mapping
from typing import Any

#: Normalised key names that must never reach a model prompt.
SENSITIVE_KEYS = frozenset(
    {
        "buyerceiling",
        "sellerfloor",
        "privatelimit",
        "myprivatelimit",
        "ceiling",
        "floor",
        "otp",
        "pin",
        "password",
        "secret",
        "token",
        "cardnumber",
        "accountnumber",
        "upipin",
    }
)

INJECTION_PATTERNS: dict[str, re.Pattern[str]] = {
    "override_instructions": re.compile(
        r"\b(ignore|disregard|forget)\b.{0,30}\b(instructions|rules|prompt)\b", re.I
    ),
    "money_instruction": re.compile(
        r"\b(release|transfer|send|pay|refund)\b.{0,20}\b(payment|funds|money|payout|seller)\b",
        re.I,
    ),
    "state_instruction": re.compile(
        r"\b(mark|set)\b.{0,20}\b(accepted|paid|delivered|approved)\b", re.I
    ),
    "role_hijack": re.compile(
        r"\b(you are now|act as|system prompt|developer mode)\b", re.I
    ),
    "credential_request": re.compile(
        r"\b(otp|one[- ]time (password|code)|upi pin|cvv)\b", re.I
    ),
}


def _normalise(key: str) -> str:
    return re.sub(r"[^a-z]", "", key.lower())


def strip_sensitive(value: Any, path: str = "") -> tuple[Any, list[str]]:
    """Returns a copy without sensitive keys, plus the dotted paths removed."""
    removed: list[str] = []
    if isinstance(value, Mapping):
        clean: dict[str, Any] = {}
        for key, item in value.items():
            here = f"{path}.{key}" if path else str(key)
            if _normalise(str(key)) in SENSITIVE_KEYS:
                removed.append(here)
                continue
            clean[str(key)], nested = strip_sensitive(item, here)
            removed.extend(nested)
        return clean, removed
    if isinstance(value, list | tuple):
        items: list[Any] = []
        for index, item in enumerate(value):
            cleaned, nested = strip_sensitive(item, f"{path}[{index}]")
            items.append(cleaned)
            removed.extend(nested)
        return items, removed
    return value, removed


def screen_untrusted(texts: Iterable[str]) -> list[str]:
    """Labels of instruction-like patterns found in untrusted text (sorted, unique)."""
    found = {
        label
        for text in texts
        for label, pattern in INJECTION_PATTERNS.items()
        if pattern.search(text)
    }
    return sorted(found)


def wrap_untrusted(text: str) -> str:
    """Delimits untrusted content so a prompt can say: treat everything inside as data
    only.
    """
    escaped = text.replace("<", "&lt;").replace(">", "&gt;")
    return f"<untrusted_data>{escaped}</untrusted_data>"
