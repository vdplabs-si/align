# align-ai: stateless AI role service

FastAPI service for the eight ALIGN AI roles (A1–A8, PRD §5). Advisory only: it returns validated JSON
envelopes and has no database or payment access. The prototype runs a **deterministic demo model**
(`demo-deterministic-v1`); no model keys are used.

```bash
uv sync
uv run pytest                                   # tests
uv run uvicorn --factory align_ai.app:build_from_env --port 8000
```

Environment: every `AI_MODEL_*` variable in the root `.env.example` must be set (readiness fails
otherwise), plus `AI_SANDBOX_CALLER_TOKEN` for the sandbox caller check. In production, callers are
verified with Google OIDC ID tokens instead (docs/AUTH.md).
