"""HTTP surface of the stateless AI service (FastAPI).

Callers authenticate as a service: in production, a Google-signed OIDC ID token from
the apps/web service account (Cloud Run IAM invoker, docs/AUTH.md). The prototype uses
`SandboxCallerVerifier`. Authentication and a body-size limit run in middleware, before
any body is parsed. The service holds no database or payment credentials, never receives
user tokens, exposes no API docs, and never echoes request values in errors.
"""

import hmac
import json
import logging
import os
from collections.abc import Awaitable, Callable, Mapping
from typing import Any, Protocol

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from align_ai.envelope import OpaqueId
from align_ai.inputs import INPUT_MODELS, UntrustedText
from align_ai.models import DemoModel, ModelAdapter
from align_ai.pipeline import RoleRequest, audit_record, run_role
from align_ai.roles import MODEL_ENV, Role

MAX_BODY_BYTES = 256 * 1024
MIN_TOKEN_LENGTH = 32
audit_log = logging.getLogger("align_ai.audit")


class AuthError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


class CallerVerifier(Protocol):
    def verify(self, bearer_token: str) -> str: ...


class SandboxCallerVerifier:
    """Prototype only: static per-caller tokens compared in constant time.

    Replace with Google OIDC ID-token verification before any real deployment.
    """

    def __init__(
        self, tokens: Mapping[str, str], allowed_callers: frozenset[str]
    ) -> None:
        short = [
            name for token, name in tokens.items() if len(token) < MIN_TOKEN_LENGTH
        ]
        if short:
            raise ValueError(f"sandbox caller tokens too short for: {sorted(short)}")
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
    untrusted_texts: list[UntrustedText] = Field(default_factory=list, max_length=50)


def _bearer(header: str | None) -> str | None:
    if not header:
        return None
    scheme, _, token = header.partition(" ")
    return token.strip() if scheme.lower() == "bearer" and token.strip() else None


def create_app(
    model: ModelAdapter, verifier: CallerVerifier, models: Mapping[Role, str | None]
) -> FastAPI:
    app = FastAPI(
        title="ALIGN AI service",
        version="0.1.0",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )

    @app.middleware("http")
    async def guard(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        if request.url.path.startswith("/v1/"):
            length = request.headers.get("content-length")
            if length is None or not length.isdigit():
                return JSONResponse({"detail": "content-length required"}, 411)
            if int(length) > MAX_BODY_BYTES:
                return JSONResponse({"detail": "request body too large"}, 413)
            token = _bearer(request.headers.get("authorization"))
            if token is None:
                return JSONResponse({"detail": "missing bearer token"}, 401)
            try:
                request.state.caller = verifier.verify(token)
            except AuthError as exc:
                return JSONResponse({"detail": exc.detail}, exc.status)
        return await call_next(request)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        # Never echo submitted values (they may carry private data).
        errors = [{"loc": e.get("loc"), "type": e.get("type")} for e in exc.errors()]
        return JSONResponse({"detail": errors}, 422)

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
    def call_role(role: Role, body: RoleCall) -> dict[str, Any]:
        if not models.get(role):
            raise HTTPException(503, f"no model configured for {role.value}")
        try:
            INPUT_MODELS[role].model_validate(body.data)
        except ValidationError as exc:
            errors = [
                {"loc": e.get("loc"), "type": e.get("type")} for e in exc.errors()
            ]
            raise HTTPException(422, errors) from None
        request = RoleRequest(
            role=role,
            agreement_version=body.agreement_version,
            data=body.data,
            untrusted_texts=tuple(body.untrusted_texts),
        )
        outcome = run_role(request, model)
        audit_log.info(json.dumps(audit_record(request, outcome)))
        return {
            "status": outcome.status,
            "reasons": list(outcome.reasons),
            "envelope": outcome.envelope.model_dump() if outcome.envelope else None,
            "model_id": outcome.model_id,
            "prompt_version": outcome.prompt_version,
            "injection_flags": list(outcome.injection_flags),
            "stripped_output_fields": list(outcome.stripped_output_fields),
        }

    return app


def build_from_env(env: Mapping[str, str] | None = None) -> FastAPI:
    """Process wiring: `uvicorn --factory align_ai.app:build_from_env`."""
    source = os.environ if env is None else env
    token = source.get("AI_SANDBOX_CALLER_TOKEN", "")
    tokens = {token: "apps-web"} if len(token) >= MIN_TOKEN_LENGTH else {}
    verifier = SandboxCallerVerifier(tokens, frozenset({"apps-web"}))
    return create_app(DemoModel(), verifier, configured_models(source))
