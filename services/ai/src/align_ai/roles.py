"""The eight ALIGN AI roles (PRD §5.1). Each needs a configured model id; a missing one
fails readiness.
"""

from enum import StrEnum


class Role(StrEnum):
    BUYER_INTENT = "buyer_intent"  # A1
    LISTING_VISION = "listing_vision"  # A2
    SCAM_RISK = "scam_risk"  # A3
    NEGOTIATION = "negotiation"  # A4
    RECEIPT_EXTRACTION = "receipt_extraction"  # A5
    ARRIVAL_COMPARE = "arrival_compare"  # A6
    RETURN_TRIAGE = "return_triage"  # A7
    SETTLEMENT_EXPLAIN = "settlement_explain"  # A8


#: Environment variable holding each role's model id (names match .env.example).
MODEL_ENV: dict[Role, str] = {
    Role.BUYER_INTENT: "AI_MODEL_INTENT",
    Role.LISTING_VISION: "AI_MODEL_LISTING_VISION",
    Role.SCAM_RISK: "AI_MODEL_SCAM_RISK",
    Role.NEGOTIATION: "AI_MODEL_NEGOTIATION",
    Role.RECEIPT_EXTRACTION: "AI_MODEL_RECEIPT",
    Role.ARRIVAL_COMPARE: "AI_MODEL_ARRIVAL_COMPARE",
    Role.RETURN_TRIAGE: "AI_MODEL_RETURN_TRIAGE",
    Role.SETTLEMENT_EXPLAIN: "AI_MODEL_SETTLEMENT_EXPLAIN",
}

#: Below this confidence an output always goes to a human (PRD §5.2, [DECK]).
CONFIDENCE_HUMAN_THRESHOLD = 0.60

PROMPT_VERSIONS: dict[Role, str] = {role: f"{role.value}-v1" for role in Role}
