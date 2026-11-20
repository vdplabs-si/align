import json
from dataclasses import replace
from typing import Any

import pytest
from pydantic import ValidationError

from align_ai.envelope import Finding
from align_ai.models import DemoModel, Prompt
from align_ai.pipeline import RoleRequest, audit_record, run_role
from align_ai.roles import Role
from tests.fakes import ScriptedModel, envelope

AGREEMENT = "a" * 64
BASE = RoleRequest(
    role=Role.ARRIVAL_COMPARE,
    agreement_version=AGREEMENT,
    data={
        "requirements": [{"id": "req-1", "requirement": "Charger included"}],
        "observations": [
            {"requirement_id": "req-1", "observed": "present", "evidence_ref": "ev-1"}
        ],
    },
)
TWO = {
    "requirements": [
        {"id": "req-1", "requirement": "Screen uncracked"},
        {"id": "req-2", "requirement": "Charger included"},
    ],
    "observations": [
        {"requirement_id": "req-1", "observed": "present", "evidence_ref": "ev-1"},
        {"requirement_id": "req-2", "observed": "present", "evidence_ref": "ev-2"},
    ],
}


def request(**overrides: Any) -> RoleRequest:
    return replace(BASE, **overrides)


def finding(
    req: str, result: str = "matched", refs: list[str] | None = None
) -> dict[str, Any]:
    return {
        "requirement_id": req,
        "result": result,
        "evidence_refs": refs or [],
        "reason": "x",
    }


def test_FR_11_confidence_below_threshold_routes_to_human_review() -> None:
    out = run_role(request(), ScriptedModel(lambda p: envelope(p, confidence=0.59)))
    assert out.status == "human_review"
    assert out.reasons == ("low_confidence",)
    assert out.envelope is not None
    assert out.envelope.summary.startswith("Review needed.")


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


@pytest.mark.parametrize("bad", ['"0.95"', "true", "null"])
def test_FR_18_the_schema_is_strict_and_never_coerces_values(bad: str) -> None:
    def coerced(p: Prompt) -> str:
        return envelope(p).replace('"confidence": 0.9', f'"confidence": {bad}')

    out = run_role(request(), ScriptedModel(coerced, coerced))
    assert out.reasons[0] == "invalid_model_output"


def test_FR_18_wrongly_typed_output_falls_back_instead_of_crashing() -> None:
    out = run_role(request(), ScriptedModel(lambda p: envelope(p, findings=5), "[]"))
    assert out.status == "human_review"
    assert out.reasons[0] == "invalid_model_output"


def test_FR_18_a_model_exception_is_a_fallback_not_a_crash() -> None:
    def boom(p: Prompt) -> str:
        raise RuntimeError("model down")

    out = run_role(request(), ScriptedModel(boom))
    assert out.reasons == ("model_error", "RuntimeError")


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


@pytest.mark.parametrize(
    ("override", "reason"),
    [
        ({"role": "settlement_explain"}, "role_mismatch"),
        ({"agreement_version": "b" * 64}, "agreement_version_mismatch"),
        ({"prompt_version": "attacker-v9"}, "prompt_version_mismatch"),
    ],
)
def test_FR_18_outputs_for_another_role_version_or_prompt_are_rejected(
    override: dict[str, str], reason: str
) -> None:
    out = run_role(request(), ScriptedModel(lambda p: envelope(p, **override)))
    assert (out.status, out.reasons, out.envelope) == ("human_review", (reason,), None)


@pytest.mark.parametrize(
    ("findings", "reason"),
    [
        ([], "incomplete_findings"),
        ([finding("req-1", refs=["ev-1"])], "incomplete_findings"),
        (
            [
                finding("req-1", refs=["ev-1"]),
                finding("req-2", refs=["ev-2"]),
                finding("req-x"),
            ],
            "unexpected_findings",
        ),
        (
            [
                finding("req-1", refs=["ev-1"]),
                finding("req-1", "mismatch", ["ev-1"]),
                finding("req-2", refs=["ev-2"]),
            ],
            "duplicate_findings",
        ),
    ],
)
def test_FR_11_findings_must_answer_exactly_the_agreed_requirements(
    findings: list[dict[str, Any]], reason: str
) -> None:
    model = ScriptedModel(
        lambda p: envelope(p, findings=findings, summary="All agreed checks match.")
    )
    out = run_role(request(data=TWO), model)
    assert (out.status, out.reasons, out.envelope) == ("human_review", (reason,), None)


def test_FR_11_evidence_must_belong_to_the_requirement_it_supports() -> None:
    swapped = [finding("req-1", refs=["ev-2"]), finding("req-2", refs=["ev-1"])]
    out = run_role(
        request(data=TWO), ScriptedModel(lambda p: envelope(p, findings=swapped))
    )
    assert out.reasons == ("unknown_evidence_ref",)


def test_AT_01_a_match_without_evidence_is_downgraded_and_sent_to_a_person() -> None:
    claims = [finding("req-1"), finding("req-2")]
    model = ScriptedModel(
        lambda p: envelope(
            p, findings=claims, summary="Every check matches. Safe to accept."
        )
    )
    out = run_role(request(data=TWO), model)
    assert out.status == "human_review"
    assert out.reasons == ("unevidenced_claim",)
    assert out.envelope is not None
    assert {f.result for f in out.envelope.findings} == {"unverified"}
    assert "Safe to accept" not in out.envelope.summary


def test_FR_11_an_unmet_doorstep_claim_without_evidence_cannot_steer_the_outcome() -> (
    None
):
    claims = [finding("req-1", "unmet")]
    out = run_role(request(), ScriptedModel(lambda p: envelope(p, findings=claims)))
    assert out.reasons == ("unevidenced_claim",)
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
        out = run_role(request(role=role, data={"items": []}), DemoModel())
        assert out.status == "human_review"
        assert out.reasons == ("low_confidence",)


def test_AT_18_the_audit_record_holds_ids_outcomes_and_flag_labels_only() -> None:
    req = request()
    out = run_role(req, ScriptedModel(envelope))
    record = audit_record(req, out)
    assert record["evidence_refs"] == ["ev-1"]
    assert "Charger included" not in json.dumps(record)
    assert set(record) == {
        "role",
        "agreement_version",
        "model_id",
        "prompt_version",
        "status",
        "reasons",
        "evidence_refs",
        "injection_flags",
        "stripped_output_fields",
    }
