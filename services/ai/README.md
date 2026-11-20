# align-ai: stateless AI role service

FastAPI service for the eight ALIGN AI roles (A1–A8, PRD §5). Advisory only: it returns validated JSON envelopes and
has no database or payment access. The prototype runs a **deterministic demo model** (`demo-deterministic-v1`); no
model keys are used, and outputs are illustrative.

## Setup

```bash
cd services/ai
uv sync                       # creates .venv with Python 3.12 and the locked dependencies
cp ../../.env.example .env    # then set the variables below
```

Required environment:

| Variable | Value for the prototype |
| --- | --- |
| `AI_MODEL_INTENT`, `AI_MODEL_LISTING_VISION`, `AI_MODEL_SCAM_RISK`, `AI_MODEL_NEGOTIATION`, `AI_MODEL_RECEIPT`, `AI_MODEL_ARRIVAL_COMPARE`, `AI_MODEL_RETURN_TRIAGE`, `AI_MODEL_SETTLEMENT_EXPLAIN` | `demo-deterministic-v1` each; a missing one fails readiness |
| `AI_SANDBOX_CALLER_TOKEN` | At least 32 random characters; apps/web sends it as `Authorization: Bearer ...` |

uv doesn't load `.env` automatically. Export the variables in your shell, or use `uv run --env-file .env ...`.

## Run

```bash
uv run --env-file .env uvicorn --factory align_ai.app:build_from_env --port 8000
```

| Endpoint | Purpose |
| --- | --- |
| `GET /healthz` | Liveness: `{"status":"ok"}` |
| `GET /readyz` | `{"status":"ready"}`, or 503 listing roles without a model |
| `POST /v1/roles/{role}` | Run one role. Needs the bearer token; body `{"agreement_version": "...", "data": {...}, "untrusted_texts": [...]}` |

Example (doorstep comparison, role A6):

```bash
curl -s http://localhost:8000/v1/roles/arrival_compare \
  -H "Authorization: Bearer $AI_SANDBOX_CALLER_TOKEN" -H "Content-Type: application/json" \
  -d '{"agreement_version":"agr-v1","data":{"requirements":[{"id":"req-1","requirement":"Screen uncracked"}],"observations":[{"requirement_id":"req-1","observed":"present","evidence_ref":"ev-1"}]}}'
```

The response has `status` (`ok` or `human_review`), `reasons`, the validated `envelope`, `model_id`, `prompt_version`,
`injection_flags` and `stripped_output_fields`. API docs (`/docs`, `/openapi.json`) are disabled on purpose.

## How a call is guarded

1. Authentication and a 256 KB body limit run before the body is parsed.
2. `data` must match the role's input schema exactly (`src/align_ai/inputs.py`); unknown fields are refused, so private
   limits or credentials have nowhere to travel.
3. All free text is screened for instructions (normalised Unicode, joined across fields). If anything is flagged, no model is called.
4. Model output gets one repair attempt, then strict schema validation. Role, agreement version and prompt version must
   match, findings must answer exactly the asked requirements, and evidence must belong to its requirement.
5. Claims without evidence are downgraded to "unverified"; confidence below 0.60, downgrades or instruction-like output
   send the result to a person with a server-written summary.

## Tests and checks

```bash
uv run pytest                                   # 72 tests
uv run mypy --strict src tests
uv run ruff check src tests && uv run ruff format --check src tests
```

The build judge runs these with its own fixed configuration in a fresh environment:
`bun run verify --slice 2 --iteration` from the repository root, on `build/slice-2-ai`. Don't add `conftest.py`,
`pytest.ini`, `[tool.pytest]`, `[tool.coverage]` or `.pyi` files: the judge fails on them.

In production, callers are verified with Google OIDC ID tokens instead of the sandbox token (docs/AUTH.md).
