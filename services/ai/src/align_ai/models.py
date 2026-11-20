"""Model adapter interface plus the deterministic demo model used by the prototype.

The demo model is labelled as such in every output (`model_id`). It never calls a
real model, needs no
keys, and its outputs are illustrative, not real model judgments (PRD G-07).
"""

import json
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any, Protocol

from align_ai.intent import Claim, ListingEvidence, match_listing, parse_intent
from align_ai.roles import Role

DEMO_MODEL_ID = "demo-deterministic-v1"


@dataclass(frozen=True)
class Prompt:
    role: Role
    prompt_version: str
    agreement_version: str
    system: str
    #: Already stripped of sensitive fields.
    data: Mapping[str, Any]
    #: Already wrapped in <untrusted_data> delimiters.
    untrusted: tuple[str, ...] = field(default_factory=tuple)


class ModelAdapter(Protocol):
    model_id: str

    def complete(self, prompt: Prompt) -> str: ...

    def repair(self, prompt: Prompt, bad_output: str, error: str) -> str: ...


def _envelope(
    prompt: Prompt, findings: list[dict[str, Any]], summary: str, confidence: float
) -> str:
    return json.dumps(
        {
            "role": prompt.role.value,
            "agreement_version": prompt.agreement_version,
            "findings": findings,
            "summary": summary,
            "confidence": round(confidence, 2),
            "prompt_version": prompt.prompt_version,
        }
    )


class DemoModel:
    """Deterministic stand-in for a real model, per role."""

    model_id = DEMO_MODEL_ID

    def complete(self, prompt: Prompt) -> str:
        if prompt.role is Role.ARRIVAL_COMPARE:
            return self._arrival_compare(prompt)
        if prompt.role is Role.BUYER_INTENT:
            return self._buyer_intent(prompt)
        return _envelope(
            prompt,
            [],
            "Demo model: no automated judgment for this role. A person should review.",
            0.5,
        )

    def repair(self, prompt: Prompt, bad_output: str, error: str) -> str:
        return self.complete(prompt)

    def _arrival_compare(self, prompt: Prompt) -> str:
        requirements = prompt.data.get("requirements", [])
        observations = {
            str(o.get("requirement_id")): o for o in prompt.data.get("observations", [])
        }
        findings: list[dict[str, Any]] = []
        evidenced = 0
        for req in requirements:
            req_id = str(req.get("id"))
            obs = observations.get(req_id, {})
            ref = obs.get("evidence_ref")
            seen = obs.get("observed")
            if ref and seen in ("present", "absent"):
                evidenced += 1
                result = "matched" if seen == "present" else "mismatch"
                findings.append(
                    {
                        "requirement_id": req_id,
                        "result": result,
                        "evidence_refs": [ref],
                        # Reasons cite the requirement id, never the untrusted text.
                        "reason": f"{req_id}: {seen} in the doorstep photo.",
                    }
                )
            else:
                findings.append(
                    {
                        "requirement_id": req_id,
                        "result": "unverified",
                        "evidence_refs": [],
                        "reason": f"{req_id}: not visible. Check it with the agent.",
                    }
                )
        confidence = evidenced / len(requirements) if requirements else 0.0
        open_items = len(requirements) - evidenced
        summary = (
            "Each agreed check has photo evidence. You still decide."
            if open_items == 0
            else f"{open_items} agreed check(s) could not be verified. "
            "Check them with the agent before deciding."
        )
        return _envelope(prompt, findings, summary, confidence)

    def _buyer_intent(self, prompt: Prompt) -> str:
        intent = parse_intent(str(prompt.data.get("query", "")))
        raw = prompt.data.get("listing", {})
        listing = ListingEvidence(
            price_paise=int(raw.get("price_paise", 0)),
            price_ref=str(raw.get("price_ref", "listing-price")),
            claims={
                str(k): Claim(
                    source=v.get("source"), evidence_ref=v.get("evidence_ref")
                )
                for k, v in raw.get("claims", {}).items()
            },
        )
        findings = match_listing(intent, listing)
        # Confidence is certainty about the findings, not how well the listing fits. The
        # demo's rules are deterministic: high when at least one finding rests on
        # evidence, low when nothing could be checked.
        evidenced = any(f.evidence_refs for f in findings)
        confidence = 0.9 if evidenced else 0.4
        summary = (
            "Fit is shown per requirement with evidence. "
            "Anything unverified needs proof from the seller."
            if findings
            else " ".join(intent.unknowns)
        )
        return _envelope(
            prompt, [f.model_dump() for f in findings], summary, confidence
        )
