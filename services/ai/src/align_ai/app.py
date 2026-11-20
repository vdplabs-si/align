"""HTTP surface of the stateless AI service (FastAPI).

Callers authenticate as a service: in production, a Google-signed OIDC ID token from
the apps/web
service account (Cloud Run IAM invoker, docs/AUTH.md). The prototype uses
`SandboxCallerVerifier`.
The service holds no database or payment credentials and never receives user tokens.
"""

import hmac
import os
from collections.abc import Mapping
from typing import Annotated, Any, Protocol

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from align_ai.envelope import OpaqueId
from align_ai.models import DemoModel, ModelAdapter
from align_ai.pipeline import RoleRequest, run_role
from align_ai.roles import MODEL_ENV, Role


class AuthError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


class CallerVerifier(Protocol):
    def verify(self, bearer_token: str) -> str: ...


class SandboxCallerVerifier:
    """Prototype-only: static per-caller tokens compared in constant time. Replace with
    OIDC verification.
    """

    def __init__(
        self, tokens: Mapping[str, str], allowed_callers: frozenset[str]
    ) -> None:
        self._tokens = dict(tokens)
        self._allowed = allowed_callers

    def verify(self, bearer_token: str) -> str:
        caller = None
        for token, name in self._tokens.items():
            if hmac.compare_digest(token.encode(), bearer_token.encode()):
                caller = name
        if caller is None:
            raise AuthError(401, "invalid caller token")
        if caller not in self._allowed:
            raise AuthError(403, "caller not allowed")
        return caller


def configured_models(env: Mapping[str, str]) -> dict[Role, str | None]:
    return {role: (env.get(var) or None) for role, var in MODEL_ENV.items()}


class RoleCall(BaseModel):
    model_config = ConfigDict(extra="forbid")

    agreement_version: OpaqueId
    data: dict[str, Any]
    evidence_ids: list[OpaqueId] = Field(default_factory=list, max_length=200)
    untrusted_texts: list[str] = Field(default_factory=list, max_length=50)


def create_app(
    model: ModelAdapter, verifier: CallerVerifier, models: Mapping[Role, str | None]
) -> FastAPI:
    app = FastAPI(title="ALIGN AI service", version="0.1.0")

    def caller(authorization: Annotated[str | None, Header()] = None) -> str:
        if not authorization or not authorization.startswith("Bearer "):
            raise HTTPException(401, "missing bearer token")
        try:
            return verifier.verify(authorization.removeprefix("Bearer "))
        except AuthError as exc:
            raise HTTPException(exc.status, exc.detail) from exc

    @app.get("/healthz")
    def healthz() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/readyz")
    def readyz() -> dict[str, Any]:
        missing = sorted(
            role.value for role, model_id in models.items() if not model_id
        )
        if missing:
            raise HTTPException(503, {"status": "not_ready", "missing_models": missing})
        return {"status": "ready"}

    @app.post("/v1/roles/{role}")
    def call_role(
        role: Role, body: RoleCall, _caller: Annotated[str, Depends(caller)]
    ) -> dict[str, Any]:
        if not models.get(role):
            raise HTTPException(503, f"no model configured for {role.value}")
        outcome = run_role(
            RoleRequest(
                role=role,
                agreement_version=body.agreement_version,
                data=body.data,
                evidence_ids=frozenset(body.evidence_ids),
                untrusted_texts=tuple(body.untrusted_texts),
            ),
            model,
        )
        return {
            "status": outcome.status,
            "reasons": list(outcome.reasons),
            "envelope": outcome.envelope.model_dump() if outcome.envelope else None,
            "model_id": outcome.model_id,
            "prompt_version": outcome.prompt_version,
        }

    return app


def build_from_env(env: Mapping[str, str] | None = None) -> FastAPI:
    """Process wiring: `uvicorn --factory align_ai.app:build_from_env`."""
    source = os.environ if env is None else env
    token = source.get("AI_SANDBOX_CALLER_TOKEN", "")
    verifier = SandboxCallerVerifier(
        {token: "apps-web"} if token else {}, frozenset({"apps-web"})
    )
    return create_app(DemoModel(), verifier, configured_models(source))
