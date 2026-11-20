"""A1 buyer intent and evidence-grounded fit (PRD §5.1 A1, FR-03, AT-01).

No evidence means "unverified"; a missing mandatory item means "unmet". Nothing is
ever claimed as a
match without a referenced proof. Seller declarations alone are not proof.
"""

import re
from dataclasses import dataclass
from typing import Literal

from align_ai.envelope import Finding

ClaimSource = Literal["photo_evidence", "document", "seller_declared"]

#: Phrase -> (requirement id, label, which evidence can verify it).
MUST_HAVES: tuple[tuple[re.Pattern[str], str, str, frozenset[ClaimSource]], ...] = (
    (
        re.compile(r"\bno (screen )?cracks?\b|\buncracked\b", re.I),
        "req-screen-intact",
        "Screen has no cracks",
        frozenset({"photo_evidence"}),
    ),
    (
        re.compile(r"\bcharger\b", re.I),
        "req-charger",
        "Charger included",
        frozenset({"photo_evidence"}),
    ),
    (
        re.compile(r"\bbattery\b", re.I),
        "req-battery",
        "Battery health",
        frozenset({"document"}),
    ),
    (
        re.compile(r"\b(original )?box\b", re.I),
        "req-box",
        "Original box",
        frozenset({"photo_evidence"}),
    ),
)
BUDGET = re.compile(
    # Starts with a digit and is bounded: "under rs ," and huge budgets never parse.
    r"\b(?:under|below|max(?:imum)?|up ?to|within)\s*(?:rs\.?|inr|₹)\s*"
    r"(\d[\d,]{0,13})(?!\d)",
    re.I,
)


@dataclass(frozen=True)
class Requirement:
    id: str
    label: str
    verifiable_by: frozenset[ClaimSource]


@dataclass(frozen=True)
class ParsedIntent:
    budget_paise: int | None
    requirements: tuple[Requirement, ...]
    unknowns: tuple[str, ...]


@dataclass(frozen=True)
class Claim:
    source: ClaimSource
    evidence_ref: str | None = None


@dataclass(frozen=True)
class ListingEvidence:
    price_paise: int
    price_ref: str
    claims: dict[str, Claim]


def parse_intent(text: str) -> ParsedIntent:
    budget_match = BUDGET.search(text)
    budget = int(budget_match.group(1).replace(",", "")) * 100 if budget_match else None
    requirements = tuple(
        Requirement(req_id, label, sources)
        for pattern, req_id, label, sources in MUST_HAVES
        if pattern.search(text)
    )
    unknowns: tuple[str, ...] = ()
    if budget is None and not requirements:
        unknowns = (
            "No budget or checkable requirement found. Ask a clarifying question.",
        )
    elif budget is None:
        unknowns = ("No budget given.",)
    return ParsedIntent(budget, requirements, unknowns)


def match_listing(
    intent: ParsedIntent, listing: ListingEvidence
) -> tuple[Finding, ...]:
    findings: list[Finding] = []
    if intent.budget_paise is not None:
        within = listing.price_paise <= intent.budget_paise
        findings.append(
            Finding(
                requirement_id="req-budget",
                result="matched" if within else "mismatch",
                evidence_refs=(listing.price_ref,),
                reason="Listed price is within budget."
                if within
                else "Listed price is above budget.",
            )
        )
    for req in intent.requirements:
        claim = listing.claims.get(req.id)
        if claim is None:
            findings.append(
                Finding(
                    requirement_id=req.id,
                    result="unmet",
                    reason=f"{req.label}: not offered in this listing.",
                )
            )
        elif claim.source in req.verifiable_by and claim.evidence_ref:
            findings.append(
                Finding(
                    requirement_id=req.id,
                    result="matched",
                    evidence_refs=(claim.evidence_ref,),
                    reason=f"{req.label}: supported by evidence.",
                )
            )
        else:
            findings.append(
                Finding(
                    requirement_id=req.id,
                    result="unverified",
                    reason=(
                        f"{req.label}: no proof that can verify this. Ask the seller."
                    ),
                )
            )
    return tuple(findings)
