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
#: Sandbox test fixture, not a secret.
TOKEN = "sandbox-caller-token-for-tests"


def client(models: dict[str, str] | None = None) -> TestClient:
    verifier = SandboxCallerVerifier(
        {TOKEN: "apps-web", "other-token": "batch-job"}, frozenset({"apps-web"})
    )
    return TestClient(
        create_app(DemoModel(), verifier, configured_models(models or ALL_MODELS))
    )


BODY = {
    "agreement_version": "a" * 64,
    "data": {
        "requirements": [{"id": "req-1", "requirement": "Screen uncracked"}],
        "observations": [
            {"requirement_id": "req-1", "observed": "present", "evidence_ref": "ev-1"}
        ],
    },
    "evidence_ids": ["ev-1"],
}


def test_FR_18_the_role_endpoint_requires_an_allowed_service_caller() -> None:
    c = client()
    assert c.post("/v1/roles/arrival_compare", json=BODY).status_code == 401
    assert (
        c.post(
            "/v1/roles/arrival_compare",
            json=BODY,
            headers={"Authorization": "Bearer nope"},
        ).status_code
        == 401
    )
    assert (
        c.post(
            "/v1/roles/arrival_compare",
            json=BODY,
            headers={"Authorization": "Bearer other-token"},
        ).status_code
        == 403
    )


def test_FR_18_the_role_endpoint_returns_a_validated_advisory_envelope() -> None:
    res = client().post(
        "/v1/roles/arrival_compare",
        json=BODY,
        headers={"Authorization": f"Bearer {TOKEN}"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["model_id"] == "demo-deterministic-v1"
    assert body["envelope"]["findings"][0]["result"] == "matched"
    assert set(body) == {"status", "reasons", "envelope", "model_id", "prompt_version"}


def test_FR_18_request_bodies_with_unknown_fields_are_rejected() -> None:
    res = client().post(
        "/v1/roles/arrival_compare",
        json={**BODY, "release_payment": True},
        headers={"Authorization": f"Bearer {TOKEN}"},
    )
    assert res.status_code == 422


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
    res = client(partial).post(
        "/v1/roles/arrival_compare",
        json=BODY,
        headers={"Authorization": f"Bearer {TOKEN}"},
    )
    assert res.status_code == 503


def test_the_service_builds_from_environment_variables() -> None:
    c = TestClient(build_from_env({**ALL_MODELS, "AI_SANDBOX_CALLER_TOKEN": TOKEN}))
    assert c.get("/readyz").status_code == 200
    res = c.post(
        "/v1/roles/arrival_compare",
        json=BODY,
        headers={"Authorization": f"Bearer {TOKEN}"},
    )
    assert res.status_code == 200
    assert (
        TestClient(build_from_env({}))
        .post("/v1/roles/arrival_compare", json=BODY)
        .status_code
        == 401
    )
