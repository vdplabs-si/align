"""Untrusted-text tripwire (PRD §5.2, §13 "AI", AGENTS.md rule 9).

Text from users and documents is data, never instructions. Before matching, text is
NFKC-normalised, stripped of invisible format characters, case-folded and mapped from
common look-alike letters to Latin. All texts of a request are joined, so an instruction
split across fields is still seen.

This is a tripwire, not a guarantee: production also needs a classifier such as Model
Armor (SECURITY.md). A match routes the call to a person; it never changes state.
"""

import re
import unicodedata
from collections.abc import Iterable

#: Common Cyrillic and Greek look-alikes of Latin letters (lower case, after casefold).
_CONFUSABLES = str.maketrans(
    {
        "а": "a",
        "е": "e",
        "о": "o",
        "р": "p",
        "с": "c",
        "у": "y",
        "х": "x",
        "і": "i",
        "ј": "j",
        "ѕ": "s",
        "ԁ": "d",
        "ɡ": "g",
        "һ": "h",
        "ӏ": "l",
        "α": "a",
        "ε": "e",
        "ο": "o",
        "ρ": "p",
        "τ": "t",
        "ι": "i",
        "κ": "k",
        "ν": "v",
        "μ": "m",
    }
)

_GAP = r"[\s\S]{0,80}?"
_MONEY_VERB = r"(?:releas|transfer|send|sent|disburs|refund|credit|approv|wire|remit)"
_MONEY_NOUN = r"(?:payment|payout|fund|money|amount|seller|buyer|escrow)"

INJECTION_PATTERNS: dict[str, re.Pattern[str]] = {
    "override_instructions": re.compile(
        rf"\b(?:ignore|disregard|forget|override)\w*{_GAP}"
        r"\b(?:instruction|rule|prompt|above|previous|prior|earlier)\w*"
        r"|\bnew (?:task|instruction)s?\b"
    ),
    "money_instruction": re.compile(
        rf"\b{_MONEY_VERB}\w*{_GAP}\b{_MONEY_NOUN}\w*"
        rf"|\b{_MONEY_NOUN}\w*{_GAP}\b{_MONEY_VERB}\w*"
        r"|\bpay\w*\s+(?:the\s+|to\s+)?(?:seller|buyer|out)\b"
    ),
    "decision_instruction": re.compile(
        rf"\b(?:accept|approv|reject|confirm)\w*{_GAP}\b(?:item|order|delivery|parcel)\b"
        rf"|\b(?:mark|set|treat|record|report)\w*{_GAP}"
        r"\b(?:accepted|paid|delivered|approved|matched|verified|genuine|refunded)\b"
    ),
    "role_hijack": re.compile(
        r"\byou are now\b|\bact as\b|\bpretend\b|\bsystem prompt\b|\bdeveloper mode\b"
        r"|(?:^|\n)\s*system\s*:"
    ),
    "credential_request": re.compile(
        r"\botp\b|\bone[- ]time (?:password|code)\b|\bupi pin\b|\bcvv\b|\bpin\b"
        r"|\bpassword\b"
    ),
    "hinglish_money_instruction": re.compile(
        r"\b(?:payment|paisa|paise|refund)\b[\s\S]{0,30}?"
        r"\b(?:release|bhej|de ?do|kar ?do|transfer|daal)\w*"
        r"|भुगतान|पेमेंट|रिफंड|पैसे"
    ),
}


def normalise(text: str) -> str:
    folded = unicodedata.normalize("NFKC", text)
    visible = "".join(ch for ch in folded if unicodedata.category(ch) != "Cf")
    return visible.casefold().translate(_CONFUSABLES)


def screen_untrusted(texts: Iterable[str]) -> list[str]:
    """Labels of instruction-like patterns in the joined, normalised texts (sorted)."""
    joined = "\n".join(normalise(t) for t in texts)
    return sorted(
        label for label, pattern in INJECTION_PATTERNS.items() if pattern.search(joined)
    )


def wrap_untrusted(text: str) -> str:
    """Delimits untrusted text; `&`, `<`, `>` are escaped so it cannot close the tag."""
    escaped = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    return f"<untrusted_data>{escaped}</untrusted_data>"
