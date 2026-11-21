# ALIGN

**Understand the promise. Inspect before acceptance. Release only with trust.**

ALIGN is an AI-first peer-to-peer resale marketplace (VDPLABS, India Buildathon 2026 prototype). Buyer and seller agree
on a frozen, evidence-backed item promise. A licensed payment partner reserves the buyer's funds. The buyer inspects the
item while the delivery agent waits, then either accepts (seller payout is requested) or hands it straight back (refund
follows). AI explains the evidence; it never decides or moves money.

> **Prototype status.** Everything runs in sandbox mode. No real money moves, no real courier or model is called, and AI
> output comes from a deterministic demo model. See [Project status](#project-status) for what exists today.

## Contents

- [Repository layout](#repository-layout)
- [Prerequisites](#prerequisites)
- [First-time setup](#first-time-setup)
- [Run the pieces](#run-the-pieces)
- [Tests and the build judge](#tests-and-the-build-judge)
- [Environment variables](#environment-variables)
- [Project status](#project-status)
- [Working on this repo](#working-on-this-repo)
- [Troubleshooting](#troubleshooting)

## Repository layout

| Path                                   | What it is                                                                                                                               | Stack                                        | README                              |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ----------------------------------- |
| [`packages/domain/`](packages/domain/) | Domain core: money and ledger, negotiation, frozen agreement, order and doorstep state machine. Pure, no I/O.                            | TypeScript, `bun test`                       | [README](packages/domain/README.md) |
| [`services/ai/`](services/ai/)         | Stateless AI role service (8 advisory roles) with a guarded validation pipeline                                                          | FastAPI, Python 3.12, uv                     | [README](services/ai/README.md)     |
| [`apps/web/`](apps/web/)               | Web app: every screen (W01–W18), sandbox sign-in, authorization, trade, wallet, doorstep, settlement, review services; e2e and axe tests | Next.js 16, React 19, Tailwind 4, Playwright | [README](apps/web/README.md)        |
| [`packages/db/`](packages/db/)         | AlloyDB data contract (Prisma 8 RC, pgvector), generated client types and planned migrations                                             | Prisma 8                                     | [README](packages/db/README.md)     |
| [`scripts/`](scripts/)                 | `verify.mjs` (the build judge), `judge_pytest_plugin.py`, `prd-to-md.mjs`                                                                | Node                                         |                                     |
| [`docs/`](docs/)                       | [PRD](docs/PRD.md) (generated from the `.docx`), [AUTH design](docs/AUTH.md), [wireframes](docs/wireframes/)                             |                                              |                                     |
| `.claude/plans/`                       | Build-loop runbook, acceptance contract and progress ledger                                                                              |                                              |                                     |

Also read [`AGENTS.md`](AGENTS.md) (rules for contributors and coding agents) and [`SECURITY.md`](SECURITY.md).

## Prerequisites

| Tool                             | Version                                | Check            |
| -------------------------------- | -------------------------------------- | ---------------- |
| [bun](https://bun.sh)            | 1.4 or newer (primary package manager) | `bun --version`  |
| Node.js                          | 22 or newer (Next.js runtime, scripts) | `node --version` |
| [uv](https://docs.astral.sh/uv/) | 0.12 or newer (Python service)         | `uv --version`   |
| Python                           | 3.12 (uv installs it if missing)       | `uv python list` |
| git                              | any recent                             | `git --version`  |

| Google Chrome | any recent (e2e and accessibility tests drive it) | installed in the usual place |

npm works as a fallback for the JavaScript side (see [Working on this repo](#working-on-this-repo)).

A database is not needed to run the app or the tests: the services run on in-memory repositories in sandbox mode. To
create the AlloyDB schema, see [`packages/db/README.md`](packages/db/README.md).

## First-time setup

Run these from the repository root.

```bash
# 1. JavaScript dependencies for every workspace (packages/domain, apps/web) and the tooling
bun install
#    On a OneDrive or other synced folder, use copied files instead of hardlinks:
#    bun install --backend=copyfile

# 2. Python dependencies for the AI service
cd services/ai && uv sync && cd ../..

# 3. Local environment files (never commit them)
cp .env.example apps/web/.env.local
cp .env.example services/ai/.env
#    Then fill in the values your piece needs (see "Environment variables").
```

Check the setup worked:

```bash
node node_modules/@biomejs/biome/bin/biome --version   # Version: 2.6.8
node node_modules/typescript/bin/tsc --version         # Version 7.0.2
```

## Run the pieces

### End-to-end demo (two full trades)

```bash
# Terminal 1: the AI service (reads services/ai/.env)
cd services/ai && uv run --env-file .env uvicorn --factory align_ai.app:build_from_env --port 8000

# Terminal 2: the walkthrough (reads apps/web/.env.local)
bun run demo
```

It runs two trades through the real domain, payment, doorstep and AI code. One is accepted at the door and the seller is
paid; the other is handed back and refunded. It prints each step: negotiation with hidden limits, frozen agreement,
signed top-up webhook, locked funds, check-in, buyer-only inspection token, AI comparison, refused agent acceptance,
authorized payout or device-signed handback and refund. Storage is in memory and money is sandbox only; AlloyDB
persistence comes with the Prisma step. Without the AI service running, the AI step is skipped and the rest still runs.

### Web app (`apps/web`): the full sandbox marketplace

In `apps/web/.env.local` set `SANDBOX_AUTH_ENABLED=true`, a `SESSION_SECRET` of 32+ characters and
`SANDBOX_DEMO_PINS` (one 8+ digit PIN per demo user). For AI notes, also start the AI service (above) and set
`AI_SANDBOX_CALLER_TOKEN`; without it the app works and says the AI is off.

```bash
bun run --cwd apps/web dev        # development server on http://localhost:3000
bun run --cwd apps/web build      # production build
bun run --cwd apps/web start      # serve the production build
```

One person can play every role: sign in, act, sign out, sign in as the next person. A full accepted trade:

1. **Buyer (Asha):** Wallet → add Rs 45,000 with your PIN → _Partner confirms_ (the sandbox partner's signed
   callback). Then Explore → _Phone A_ → offer and private maximum → _Start negotiation_.
2. **Seller (Ravi):** My trades → the trade → _Accept_ → _Prepare the agreement_ → _Approve version 1_.
3. **Buyer:** the trade → _Approve version 1_ → _Reserve and place order_. Note the 4-digit check-in code.
4. **Seller:** the order → _Submit dispatch_. The sandbox courier assigns the agent.
5. **Agent:** Deliveries → enter the buyer's code → _Check in_ → _Start inspection_ → mark each item.
6. **Buyer:** the order → tick the inspection box, enter your PIN → _Accept and request payout_. It shows
   _Payout pending_ until _Partner confirms_, then _Completed_.

For a return, choose _Return to the agent now_ at step 6. The agent then scans the parcel, and the refund shows
_Refund pending_ until the partner confirms. Reviewer and Payment operations see cases and alerts under _Case queue_
and _Operations_. Data is in memory and resets when the server restarts.

### AI service (`services/ai`)

```bash
cd services/ai
# Every AI_MODEL_* variable and AI_SANDBOX_CALLER_TOKEN must be set (see services/ai/.env)
uv run uvicorn --factory align_ai.app:build_from_env --port 8000
```

Check it: `curl http://localhost:8000/readyz` returns `{"status":"ready"}` once every role has a model configured.
Role calls need `Authorization: Bearer <AI_SANDBOX_CALLER_TOKEN>`. Full API notes are in
[services/ai/README.md](services/ai/README.md).

### Domain package (`packages/domain`)

A library with no server. It is used by `apps/web` and exercised through its tests:

```bash
bun run --cwd packages/domain test
```

### Regenerate the PRD

After editing `docs/ALIGN_Prototype_PRD_v2.1.docx`:

```bash
bun run docs:prd        # rewrites docs/PRD.md and docs/wireframes/*.png
```

## Tests and the build judge

Per workspace:

| Workspace         | Tests                                | Typecheck                                 | Lint and format                                                       |
| ----------------- | ------------------------------------ | ----------------------------------------- | --------------------------------------------------------------------- |
| `packages/domain` | `bun run --cwd packages/domain test` | `bun run --cwd packages/domain typecheck` | `node node_modules/@biomejs/biome/bin/biome check packages/domain`    |
| `apps/web`        | `bun run --cwd apps/web test`        | `bun run --cwd apps/web typecheck`        | `node node_modules/@biomejs/biome/bin/biome check apps/web`           |
| `services/ai`     | `cd services/ai && uv run pytest`    | `uv run mypy --strict src tests`          | `uv run ruff check src tests && uv run ruff format --check src tests` |

Apply formatting with `biome check --write <path>` or `uv run ruff format src tests`.

End-to-end and accessibility tests (Playwright with axe, against a production build, on the installed Chrome):

```bash
bun run e2e                        # same as: cd apps/web && playwright test
```

They build and start the app on port 3100 with fresh random demo PINs and run several suites:

- an accepted trade and a returned trade through the UI
- a top-up confirmed only by the signed callback, never by the redirect
- a cross-role block
- axe WCAG 2.2 AA, a no-overflow check and 44px targets on every screen at 320, 390, 768 and 1280 px

On a machine without Chrome, run `bunx playwright install chromium` and set `E2E_BROWSER_CHANNEL=chromium`.

### The judge (`scripts/verify.mjs`)

Each build slice is graded by a deterministic judge against the human-owned contract
`.claude/plans/align-acceptance.json`. Run it on the slice's branch:

```bash
bun run verify --slice 1 --iteration     # mid-slice check
bun run verify --slice 1                 # slice gate
npm run verify -- --slice 1              # same, via npm
```

Exit codes: `0` slice passes, `3` iteration passes with items still pending, `1` fail, `2` usage error. The judge
checks boundaries (no skipped tests, no suppressions, no live payment flags, contract unchanged), runs typecheck, lint
and tests with fixed flags in a minimal environment, traces each required requirement ID (for example `FR-08`) to an
executed, asserting, passing test, and measures coverage over every source file.

The judge is untrusted until the owner reviews `scripts/verify.mjs` and `scripts/judge_pytest_plugin.py` and runs
`git tag judge-baseline`. Until then every slice gate reports "judge approved by owner" as failing.

## Environment variables

`.env.example` lists every variable by name. Values never go in git: use `apps/web/.env.local` and `services/ai/.env`
locally, Secret Manager in the cloud.

| Variable                                        | Used by                                             | Notes                                                               |
| ----------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------- |
| `ALIGN_ENV`                                     | all                                                 | `local`, `sandbox` or `production`                                  |
| `PAYMENTS_LIVE_ENABLED`, `COURIER_LIVE_ENABLED` | all                                                 | Must stay `false`; the judge fails on any other value               |
| `SANDBOX_AUTH_ENABLED`                          | apps/web                                            | Demo sign-in is off unless `true`, and never on in production       |
| `SESSION_SECRET`                                | apps/web                                            | At least 32 random characters (`openssl rand -hex 32`)              |
| `SANDBOX_DEMO_PINS`                             | apps/web                                            | JSON map of demo user id to that user's PIN (8+ digits)             |
| `DATABASE_URL`                                  | packages/db (migrations); apps/web persistence next | AlloyDB, direct (`sslmode=require`) or through the Auth Proxy       |
| `AI_SERVICE_URL`                                | apps/web                                            | Usually `http://localhost:8000`                                     |
| `AI_SANDBOX_CALLER_TOKEN`                       | services/ai, apps/web                               | At least 32 characters; shared sandbox caller token                 |
| `AI_MODEL_*` (8 variables)                      | services/ai                                         | One per role; for the prototype set each to `demo-deterministic-v1` |

## Project status

The build follows the 8 slices of PRD §15, one branch each, stacked:

| Slice                   | Branch                      | Status                                                                                         |
| ----------------------- | --------------------------- | ---------------------------------------------------------------------------------------------- |
| 1. Domain contract      | `build/slice-1-domain`      | Built: 132 tests, 22/22 requirement IDs, 96.8% coverage                                        |
| 2. AI service           | `build/slice-2-ai`          | Built: 72 tests, 5/5 requirement IDs, 98.2% coverage                                           |
| 3. Marketplace journey  | `build/slice-3-marketplace` | Built: listing, negotiation and frozen-agreement services; 6/6 IDs                             |
| 4. Wallet (sandbox)     | `build/slice-4-wallet`      | Built: signed webhooks, sandbox provider, compare-and-swap wallet; 6/6 IDs                     |
| 5. Courier and doorstep | `build/slice-5-doorstep`    | Built: check-in, inspection token, step-up accept, device-signed handback; 11/11 IDs           |
| 6. Payout and refund    | `build/slice-6-settlement`  | Built: settlement orchestration, honest labels; security-reviewed; 6/6 IDs                     |
| 7. Reviewer and ops     | `build/slice-7-reviewer`    | Built: review cases and appeals, role-scoped timeline, fail-closed AI advisor; 4/4 IDs         |
| 8. Prototype release    | `build/slice-8-release`     | Built: all screens, e2e and axe gates pass; 24/24 IDs; AlloyDB contract and baseline migration |

Every slice passes its iteration gate. Slice gates also wait for the owner to review the judge and tag
`judge-baseline`. The UI screens, e2e and axe checks live on the slice 8 branch, so slices 3–7 still report e2e as
pending on their own branches.

Not done yet, and why:

- **Persistence on AlloyDB.** The contract and baseline migration are ready, but the dev cluster is unreachable from
  the laptop (direct port 5432 is blocked). Authorize the network or use the Auth Proxy (see `packages/db`), then run
  `bun run db:migrate`.
- **Live payment, courier and identity partners.** None is contracted. The app runs only in sandbox mode, and live
  flags make it refuse to run instead.

Live progress is in [`.claude/plans/align-build-progress.md`](.claude/plans/align-build-progress.md). The `dev`
branch holds only the initial documentation; build branches are local until the owner merges them.

Decisions already made: AlloyDB is the only database (including the vector store), accessed through Prisma (8.0 release
candidate) with schema-driven migrations. Payments, courier and identity run as sandbox adapters until real partners are
contracted.

## Working on this repo

- **bun first, npm compatible.** `bun.lock` is the only lockfile. npm equivalents: `npm install`,
  `npm run <script>`, `npm run dev -w apps/web`. Don't commit `package-lock.json`.
- **Rules.** The non-negotiable domain rules in [`AGENTS.md`](AGENTS.md) apply to every change, most importantly: only
  a verified buyer acceptance releases money, and everything ambiguous fails closed.
- **Commits.** Conventional Commits naming the requirement IDs they cover, for example
  `feat(orders): reserve funds atomically [FR-07, AT-06]`.
- **Security.** Report vulnerabilities privately as described in [`SECURITY.md`](SECURITY.md).

## Troubleshooting

| Problem                                                                                    | Fix                                                                                                                          |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `Cannot find module .../node_modules/@biomejs/biome/bin/biome` or `.../typescript/bin/tsc` | Package files were dropped during install (seen on OneDrive). Run `bun install --force --backend=copyfile`.                  |
| `bun x biome` downloads a package called `biome`                                           | Never use `bun x biome`: it can fetch an unrelated package. Call `node node_modules/@biomejs/biome/bin/biome`.               |
| Judge fails "on slice branch"                                                              | Switch to the slice's branch (`git switch build/slice-N-...`); each slice is judged on its own branch.                       |
| Judge fails "judge approved by owner" at a slice gate                                      | Expected until the owner reviews the judge and runs `git tag judge-baseline`.                                                |
| AI service `/readyz` returns 503                                                           | An `AI_MODEL_*` variable is missing; the response lists which.                                                               |
| AI role calls return 401                                                                   | Missing or short `AI_SANDBOX_CALLER_TOKEN`, or a request without `Authorization: Bearer ...`.                                |
| Python tests behave differently under the judge                                            | The judge uses a fresh environment, its own pytest and coverage config, and no `conftest.py`; run it to see the real result. |
