"""Per-role input schemas (allowlists).

Every level forbids unknown fields, so a private limit, credential or identity field has
nowhere to travel: apps/web must send exactly these shapes. Free text is only accepted
in `UntrustedText` fields, which the pipeline screens and delimits. Each schema also
says which requirement ids the model must answer and which evidence supports each one.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from align_ai.envelope import OpaqueId
from align_ai.intent import parse_intent
from align_ai.roles import Role
from align_ai.screening import wrap_untrusted

UntrustedText = Annotated[str, StringConstraints(max_length=2000)]


class _Input(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class RoleInput(_Input):
    def untrusted_texts(self) -> list[str]:
        return []

    def expected_requirement_ids(self) -> frozenset[str] | None:
        """Exact ids the findings must cover; None: any subset of `evidence_for`."""
        return None

    def evidence_for(self) -> dict[str, frozenset[str]]:
        """Requirement id -> evidence refs that may support a finding for it."""
        return {}

    def prompt_data(self) -> dict[str, object]:
        """Structured data for the model with every free-text field delimited."""
        return self.model_dump()


class Requirement(_Input):
    id: OpaqueId
    requirement: UntrustedText


class Observation(_Input):
    requirement_id: OpaqueId
    observed: Literal["present", "absent", "unclear"]
    evidence_ref: OpaqueId | None = None


class ArrivalCompareInput(RoleInput):
    requirements: list[Requirement] = Field(min_length=1, max_length=50)
    observations: list[Observation] = Field(default_factory=list, max_length=200)

    def untrusted_texts(self) -> list[str]:
        return [r.requirement for r in self.requirements]

    def expected_requirement_ids(self) -> frozenset[str] | None:
        return frozenset(r.id for r in self.requirements)

    def evidence_for(self) -> dict[str, frozenset[str]]:
        refs: dict[str, set[str]] = {}
        for o in self.observations:
            if o.evidence_ref:
                refs.setdefault(o.requirement_id, set()).add(o.evidence_ref)
        return {k: frozenset(v) for k, v in refs.items()}

    def prompt_data(self) -> dict[str, object]:
        data = self.model_dump()
        for item in data["requirements"]:
            item["requirement"] = wrap_untrusted(item["requirement"])
        return data


class ListingClaim(_Input):
    source: Literal["photo_evidence", "document", "seller_declared"]
    evidence_ref: OpaqueId | None = None


class Listing(_Input):
    price_paise: int = Field(gt=0, le=10**12)
    price_ref: OpaqueId
    claims: dict[OpaqueId, ListingClaim] = Field(default_factory=dict, max_length=50)


class BuyerIntentInput(RoleInput):
    query: UntrustedText
    listing: Listing

    def untrusted_texts(self) -> list[str]:
        return [self.query]

    def expected_requirement_ids(self) -> frozenset[str] | None:
        intent = parse_intent(self.query)
        ids = {r.id for r in intent.requirements}
        if intent.budget_paise is not None:
            ids.add("req-budget")
        return frozenset(ids)

    def evidence_for(self) -> dict[str, frozenset[str]]:
        refs = {"req-budget": frozenset({self.listing.price_ref})}
        for req_id, claim in self.listing.claims.items():
            if claim.evidence_ref:
                refs[req_id] = frozenset({claim.evidence_ref})
        return refs

    def prompt_data(self) -> dict[str, object]:
        data = self.model_dump()
        data["query"] = wrap_untrusted(self.query)
        return data


class TextItem(_Input):
    id: OpaqueId
    text: UntrustedText
    evidence_ref: OpaqueId | None = None


class ItemsInput(RoleInput):
    """Shared shape for roles without automated judgment in the prototype."""

    items: list[TextItem] = Field(default_factory=list, max_length=50)

    def untrusted_texts(self) -> list[str]:
        return [i.text for i in self.items]

    def evidence_for(self) -> dict[str, frozenset[str]]:
        return {
            i.id: frozenset({i.evidence_ref}) if i.evidence_ref else frozenset()
            for i in self.items
        }

    def prompt_data(self) -> dict[str, object]:
        data = self.model_dump()
        for item in data["items"]:
            item["text"] = wrap_untrusted(item["text"])
        return data


INPUT_MODELS: dict[Role, type[RoleInput]] = {
    Role.BUYER_INTENT: BuyerIntentInput,
    Role.ARRIVAL_COMPARE: ArrivalCompareInput,
    Role.LISTING_VISION: ItemsInput,
    Role.SCAM_RISK: ItemsInput,
    Role.NEGOTIATION: ItemsInput,
    Role.RECEIPT_EXTRACTION: ItemsInput,
    Role.RETURN_TRIAGE: ItemsInput,
    Role.SETTLEMENT_EXPLAIN: ItemsInput,
}
