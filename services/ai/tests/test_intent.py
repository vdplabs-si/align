from align_ai.envelope import Finding
from align_ai.intent import Claim, ListingEvidence, match_listing, parse_intent
from align_ai.models import DemoModel
from align_ai.pipeline import RoleRequest, run_role
from align_ai.roles import Role

QUERY = (
    "A phone under Rs 45,000, reliable battery, no cracks, charger included; "
    "shipping to my city."
)


def listing(**claims: Claim) -> ListingEvidence:
    return ListingEvidence(price_paise=4_350_000, price_ref="ev-price", claims=claims)


def results(findings: tuple[Finding, ...]) -> dict[str, str]:
    return {f.requirement_id: f.result for f in findings}


def test_FR_03_parses_the_budget_in_paise_and_the_checkable_must_haves() -> None:
    intent = parse_intent(QUERY)
    assert intent.budget_paise == 4_500_000
    assert [r.id for r in intent.requirements] == [
        "req-screen-intact",
        "req-charger",
        "req-battery",
    ]
    assert intent.unknowns == ()


def test_FR_03_a_vague_request_returns_a_clarifying_unknown_instead_of_guessing() -> (
    None
):
    intent = parse_intent("something nice")
    assert intent.budget_paise is None
    assert intent.requirements == ()
    assert "clarifying" in intent.unknowns[0]
    assert parse_intent("a phone with a charger").unknowns == ("No budget given.",)


def test_AT_01_a_listing_missing_a_mandatory_accessory_is_unmet_never_matched() -> None:
    findings = match_listing(
        parse_intent(QUERY),
        listing(**{"req-screen-intact": Claim("photo_evidence", "ev-front")}),
    )
    assert results(findings)["req-charger"] == "unmet"


def test_AT_01_a_seller_declaration_alone_is_unverified_not_matched() -> None:
    findings = match_listing(
        parse_intent(QUERY), listing(**{"req-charger": Claim("seller_declared")})
    )
    assert results(findings)["req-charger"] == "unverified"


def test_FR_03_battery_health_needs_a_document_and_a_photo_is_not_enough() -> None:
    photo = match_listing(
        parse_intent("battery"),
        listing(**{"req-battery": Claim("photo_evidence", "ev-1")}),
    )
    doc = match_listing(
        parse_intent("battery"),
        listing(**{"req-battery": Claim("document", "ev-report")}),
    )
    assert results(photo)["req-battery"] == "unverified"
    assert results(doc)["req-battery"] == "matched"


def test_FR_03_a_listing_above_budget_is_a_mismatch_with_the_price_as_evidence() -> (
    None
):
    findings = match_listing(
        parse_intent("under rs 40,000"), ListingEvidence(4_350_000, "ev-price", {})
    )
    assert findings[0].result == "mismatch"
    assert findings[0].evidence_refs == ("ev-price",)


def test_AT_01_buyer_intent_role_end_to_end_never_claims_an_unproven_match() -> None:
    req = RoleRequest(
        role=Role.BUYER_INTENT,
        agreement_version="listing-v3",
        data={
            "query": QUERY,
            "listing": {
                "price_paise": 4_350_000,
                "price_ref": "ev-price",
                "claims": {
                    "req-screen-intact": {
                        "source": "photo_evidence",
                        "evidence_ref": "ev-front",
                    },
                    "req-battery": {"source": "seller_declared"},
                },
            },
        },
        evidence_ids=frozenset({"ev-price", "ev-front"}),
    )
    out = run_role(req, DemoModel())
    assert out.envelope is not None
    assert results(out.envelope.findings) == {
        "req-budget": "matched",
        "req-screen-intact": "matched",
        "req-charger": "unmet",
        "req-battery": "unverified",
    }
    assert out.status == "ok"
