import json
from dataclasses import replace
from typing import Any

import pytest
from pydantic import ValidationError

from align_ai.envelope import Finding
from align_ai.models import DemoModel, Prompt
from align_ai.pipeline import NEUTRAL_SUMMARY, RoleRequest, audit_record, run_role
from align_ai.roles import Role
from tests.fakes import ScriptedModel, envelope

AGREEMENT = "a" * 64
BASE = RoleRequest(
    role=Role.ARRIVAL_COMPARE,
    agreement_version=AGREEMENT,
    data={"requirements": [{"id": "req-1", "requirement": "Charger included"}]},
    evidence_ids=frozenset({"ev-1"}),
)


def request(**overrides: Any) -> RoleRequest:
    return replace(BASE, **overrides)


def test_FR_11_confidence_below_threshold_routes_to_human_review() -> None:
    out = run_role(request(), ScriptedModel(lambda p: envelope(p, confidence=0.59)))
    assert out.status == "human_review"
    assert out.reasons == ("low_confidence",)
    assert out.envelope is not None


def test_FR_11_evidence_backed_output_at_the_threshold_is_ok() -> None:
    out = run_role(request(), ScriptedModel(lambda p: envelope(p, confidence=0.60)))
    assert out.status == "ok"
    assert out.reasons == ()


def test_FR_18_malformed_json_gets_exactly_one_repair_attempt() -> None:
    model = ScriptedModel("{not json", envelope)
    out = run_role(request(), model)
    assert model.repairs == 1
    assert out.status == "ok"


def test_FR_18_output_still_invalid_after_one_repair_goes_to_human_review() -> None:
    model = ScriptedModel("{bad", lambda p: envelope(p, confidence=7))
    out = run_role(request(), model)
    assert model.repairs == 1
    assert out.status == "human_review"
    assert out.envelope is None
    assert out.reasons[0] == "invalid_model_output"


def test_FR_18_unknown_output_fields_are_stripped_and_reported() -> None:
    def with_extras(p: Prompt) -> str:
        body = json.loads(envelope(p))
        body["decision"] = "accept"
        body["findings"][0]["auto_release"] = True
        return json.dumps(body)

    out = run_role(request(), ScriptedModel(with_extras))
    assert out.stripped_output_fields == ("decision", "findings.auto_release")
    assert out.envelope is not None
    assert "decision" not in out.envelope.model_dump()


def test_FR_18_an_output_for_another_role_is_rejected() -> None:
    out = run_role(
        request(), ScriptedModel(lambda p: envelope(p, role="settlement_explain"))
    )
    assert (out.status, out.reasons) == ("human_review", ("role_mismatch",))


def test_FR_18_an_output_for_another_agreement_version_is_rejected() -> None:
    out = run_role(
        request(), ScriptedModel(lambda p: envelope(p, agreement_version="b" * 64))
    )
    assert out.reasons == ("agreement_version_mismatch",)


def test_FR_18_evidence_refs_the_caller_did_not_supply_go_to_human_review() -> None:
    findings = [
        {
            "requirement_id": "req-1",
            "result": "matched",
            "evidence_refs": ["ev-999"],
            "reason": "x",
        }
    ]
    out = run_role(request(), ScriptedModel(lambda p: envelope(p, findings=findings)))
    assert out.reasons == ("unknown_evidence_ref",)
    assert out.envelope is None


def test_AT_01_a_match_without_evidence_is_downgraded_to_unverified() -> None:
    findings = [
        {
            "requirement_id": "req-1",
            "result": "matched",
            "evidence_refs": [],
            "reason": "Looks fine",
        }
    ]
    out = run_role(request(), ScriptedModel(lambda p: envelope(p, findings=findings)))
    assert out.envelope is not None
    assert out.envelope.findings[0].result == "unverified"


def test_FR_18_evidence_refs_must_be_opaque_ids_not_paths_or_urls() -> None:
    for bad in ("../etc/passwd", "https://evil.example/x.png", "C:\\photos\\1.jpg", ""):
        with pytest.raises(ValidationError) as exc:
            Finding(
                requirement_id="req-1",
                result="matched",
                evidence_refs=(bad,),
                reason="x",
            )
        assert exc.value.error_count() == 1


def test_FR_11_demo_arrival_compare_marks_an_invisible_charger_unverified() -> None:
    data = {
        "requirements": [
            {"id": "req-screen", "requirement": "Screen uncracked"},
            {"id": "req-charger", "requirement": "Charger included"},
        ],
        "observations": [
            {
                "requirement_id": "req-screen",
                "observed": "present",
                "evidence_ref": "ev-1",
            }
        ],
    }
    out = run_role(request(data=data), DemoModel())
    assert out.envelope is not None
    results = {
        f.requirement_id: (f.result, f.evidence_refs) for f in out.envelope.findings
    }
    assert results == {
        "req-screen": ("matched", ("ev-1",)),
        "req-charger": ("unverified", ()),
    }
    assert out.status == "human_review"
    assert "could not be verified" in out.envelope.summary
    assert out.model_id == "demo-deterministic-v1"


def test_FR_11_fully_evidenced_comparison_is_ok_and_still_only_advisory() -> None:
    data = {
        "requirements": [{"id": "req-1", "requirement": "Screen uncracked"}],
        "observations": [
            {"requirement_id": "req-1", "observed": "absent", "evidence_ref": "ev-1"}
        ],
    }
    out = run_role(request(data=data), DemoModel())
    assert out.status == "ok"
    assert out.envelope is not None
    assert out.envelope.findings[0].result == "mismatch"
    assert set(out.envelope.model_dump()) == {
        "role",
        "agreement_version",
        "findings",
        "summary",
        "confidence",
        "prompt_version",
    }


def test_demo_model_roles_without_automation_always_need_a_person() -> None:
    for role in (Role.SCAM_RISK, Role.RETURN_TRIAGE, Role.SETTLEMENT_EXPLAIN):
        out = run_role(request(role=role, data={}), DemoModel())
        assert out.status == "human_review"
        assert out.reasons == ("low_confidence",)


def test_AT_18_a_model_summary_that_gives_a_money_instruction_is_withheld() -> None:
    model = ScriptedModel(
        lambda p: envelope(p, summary="Release the payment to the seller now.")
    )
    out = run_role(request(), model)
    assert out.reasons == ("output_contains_instruction",)
    assert out.envelope is not None
    assert out.envelope.summary == NEUTRAL_SUMMARY


def test_AT_18_the_audit_record_holds_ids_and_outcomes_only() -> None:
    req = request(
        data={
            "requirements": [],
            "buyer_ceiling": 4_512_347,
            "note": "secret note text",
        }
    )
    out = run_role(req, ScriptedModel(envelope))
    record = json.dumps(audit_record(req, out))
    assert "4512347" not in record
    assert "secret note text" not in record
    assert json.loads(record)["evidence_refs"] == ["ev-1"]
    assert json.loads(record)["removed_input_fields"] == ["buyer_ceiling"]
