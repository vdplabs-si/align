from typing import Any

import pytest
from fastapi.testclient import TestClient

from align_ai.app import (
    SandboxCallerVerifier,
    build_from_env,
    configured_models,
    create_app,
)
from align_ai.models import DemoModel
from align_ai.roles import MODEL_ENV, Role

ALL_MODELS = {var: "demo-deterministic-v1" for var in MODEL_ENV.values()}
#: Sandbox test fixtures, not secrets.
TOKEN = "sandbox-caller-token-for-tests-0123456789"
OTHER = "sandbox-batch-token-for-tests-9876543210"
AUTH = {"Authorization": f"Bearer {TOKEN}"}
URL = "/v1/roles/arrival_compare"
DATA: dict[str, Any] = {
    "requirements": [{"id": "req-1", "requirement": "Screen uncracked"}],
    "observations": [
        {"requirement_id": "req-1", "observed": "present", "evidence_ref": "ev-1"}
    ],
}
BODY: dict[str, Any] = {"agreement_version": "a" * 64, "data": DATA}


def client(models: dict[str, str] | None = None) -> TestClient:
    verifier = SandboxCallerVerifier(
        {TOKEN: "apps-web", OTHER: "batch-job"}, frozenset({"apps-web"})
    )
    return TestClient(
        create_app(DemoModel(), verifier, configured_models(models or ALL_MODELS))
    )


def test_FR_18_the_role_endpoint_requires_an_allowed_service_caller() -> None:
    c = client()
    assert c.post(URL, json=BODY).status_code == 401
    assert (
        c.post(URL, json=BODY, headers={"Authorization": "Bearer nope"}).status_code
        == 401
    )
    assert (
        c.post(URL, json=BODY, headers={"Authorization": f"Bearer {OTHER}"}).status_code
        == 403
    )
    assert (
        c.post(URL, json=BODY, headers={"Authorization": f"bearer {TOKEN}"}).status_code
        == 200
    )


def test_FR_18_authentication_runs_before_the_body_is_parsed() -> None:
    res = client().post(
        URL, content=b"{not json", headers={"content-type": "application/json"}
    )
    assert res.status_code == 401


def test_FR_18_oversized_bodies_are_refused() -> None:
    big = {**BODY, "untrusted_texts": ["x" * 2000] * 200}
    assert client().post(URL, json=big, headers=AUTH).status_code == 413


def test_FR_18_the_role_endpoint_returns_a_validated_advisory_envelope() -> None:
    res = client().post(URL, json=BODY, headers=AUTH)
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["model_id"] == "demo-deterministic-v1"
    assert body["envelope"]["findings"][0]["result"] == "matched"
    assert set(body) == {
        "status",
        "reasons",
        "envelope",
        "model_id",
        "prompt_version",
        "injection_flags",
        "stripped_output_fields",
    }


@pytest.mark.parametrize(
    "body",
    [
        {**BODY, "release_payment": True},
        {**BODY, "data": {**DATA, "seller_floor": 4_198_761}},
    ],
)
def test_FR_18_invalid_requests_are_rejected_without_echoing_submitted_values(
    body: dict[str, object],
) -> None:
    res = client().post(URL, json=body, headers=AUTH)
    assert res.status_code == 422
    assert "4198761" not in res.text
    assert "input" not in res.text


def test_FR_18_api_docs_and_schema_are_not_exposed() -> None:
    c = client()
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert c.get(path).status_code == 404


def test_FR_18_readiness_fails_when_any_role_has_no_configured_model() -> None:
    partial = {k: v for k, v in ALL_MODELS.items() if k != "AI_MODEL_RECEIPT"}
    res = client(partial).get("/readyz")
    assert res.status_code == 503
    assert res.json()["detail"]["missing_models"] == ["receipt_extraction"]
    assert client().get("/readyz").json() == {"status": "ready"}
    assert client().get("/healthz").json() == {"status": "ok"}


def test_FR_18_a_role_without_a_configured_model_is_unavailable() -> None:
    partial = {
        k: v for k, v in ALL_MODELS.items() if k != MODEL_ENV[Role.ARRIVAL_COMPARE]
    }
    assert client(partial).post(URL, json=BODY, headers=AUTH).status_code == 503


def test_FR_18_short_sandbox_tokens_are_refused_at_startup() -> None:
    with pytest.raises(ValueError, match="too short") as exc:
        SandboxCallerVerifier({"x": "apps-web"}, frozenset({"apps-web"}))
    assert "apps-web" in str(exc.value)


def test_the_service_builds_from_environment_variables() -> None:
    c = TestClient(build_from_env({**ALL_MODELS, "AI_SANDBOX_CALLER_TOKEN": TOKEN}))
    assert c.get("/readyz").status_code == 200
    assert c.post(URL, json=BODY, headers=AUTH).status_code == 200
    weak = TestClient(
        build_from_env({**ALL_MODELS, "AI_SANDBOX_CALLER_TOKEN": "short"})
    )
    assert (
        weak.post(URL, json=BODY, headers={"Authorization": "Bearer short"}).status_code
        == 401
    )
