# AGENTS.md: ALIGN

Shared instructions for AI coding agents (Claude Code, Codex, Cursor, Copilot, ...) and humans working in this repo.
`CLAUDE.md` imports this file. Put rules every agent needs here, not there.

## What ALIGN is

An AI-first peer-to-peer resale marketplace (VDPLABS, India Buildathon 2026 prototype). Buyer and seller agree on a
**frozen, evidence-backed item promise**. A **licensed payment partner** reserves the buyer's funds. The buyer inspects the
item **while the delivery agent is present**, then either **accepts** (seller payout is requested) or **hands it straight
back** (refund follows). AI explains and compares evidence. It never decides, accepts or moves money.

| Read this | For |
| --- | --- |
| [`docs/PRD.md`](docs/PRD.md) | Requirements. Generated from `docs/ALIGN_Prototype_PRD_v2.1.docx`, the source of truth |
| [`docs/wireframes/`](docs/wireframes/) | `W01`–`W18` desktop and `M01`–`M04` mobile screens, named `<ID>-<screen>.png` |
| [`SECURITY.md`](SECURITY.md) | Threat model, required controls, vulnerability reporting |
| [`docs/AUTH.md`](docs/AUTH.md) | Identities, sessions, step-up, check-in vs acceptance, permission matrix |

## Project status

**Pre-code.** Only docs and tooling exist. The layout below is the **planned** architecture (PRD §12). Create each
directory when its slice lands (PRD §15 build order). Never describe planned components as built, and never claim
live payment, courier or model results that don't exist (PRD goal G-07).

## Planned layout and stack

| Path | Responsibility | Stack |
| --- | --- | --- |
| `apps/web/` | Buyer, seller, agent and reviewer UI plus API routes. **Sole writer** of order, wallet-mirror and ledger state. | Next.js (App Router), TypeScript |
| `packages/domain/` | Pure state machines, transition guards and ledger invariants (PRD §7). No I/O. | TypeScript, `bun test` |
| `services/ai/` | Stateless AI roles A1–A8 (PRD §5). Returns schema-validated JSON only. **No DB writes, no payment keys.** | FastAPI, Python 3.12, uv |
| `scripts/` | Repo tooling, e.g. `prd-to-md.mjs` | Node/bun, zero deps |
| `docs/` | PRD, AUTH, wireframes | |

**Database (owner decision):** AlloyDB for PostgreSQL is the only database, for relational data and for the vector
store (pgvector embeddings in AlloyDB). Access goes through **Prisma ORM** (8.0 release candidate, pinned exactly) with
schema-driven migrations; don't write manual SQL scripts or raw queries. If something can't be expressed through
Prisma, stop and ask.

Target platform (from the pitch deck; confirm before depending on it): Cloud Run, AlloyDB for PostgreSQL, Identity
Platform, private versioned Cloud Storage, Pub/Sub and Cloud Tasks, Secret Manager, Cloud KMS, Cloud Armor, Model Armor,
Cloud Logging.

## Package managers: bun first, npm compatible

bun is the package manager and script runner. npm must keep working as a fallback.

- `bun.lock` is the **only** committed lockfile. It appears with the first dependency. `.npmrc` sets `package-lock=false`.
  Never commit `package-lock.json`, `yarn.lock` or `pnpm-lock.yaml`.
- CI installs with `bun install --frozen-lockfile`.
- Keep scripts runtime-neutral so `npm run x` behaves like `bun run x`. Root scripts must not use `bun --filter`
  or bun-only shell syntax, and code that runs on Node (Next.js server, scripts) must not use `Bun.*` APIs.
- Internal workspace dependencies use `"*"`, not `"workspace:*"`, because npm doesn't support the `workspace:` protocol.
- Versions are pinned exactly (`bunfig.toml` `exact = true`, `.npmrc` `save-exact=true`).
- bun blocks dependency lifecycle scripts unless the package is in `trustedDependencies`. Each addition needs a reason in the PR.
- `services/ai` uses **uv** with `uv.lock` committed. Don't use pip or poetry.

| Task | bun (primary) | npm (fallback) |
| --- | --- | --- |
| Install | `bun install` | `npm install` |
| CI install | `bun install --frozen-lockfile` | use bun |
| Run a root script | `bun run <script>` | `npm run <script>` |
| Run a workspace script | `bun run --cwd apps/web dev` | `npm run dev -w apps/web` |
| Add a dependency to a workspace | `cd apps/web && bun add <pkg>` | `npm install <pkg> -w apps/web` |
| Run a package binary | `bunx <bin>` | `npx <bin>` |
| Audit dependencies | `bun audit` | `npm audit` |
| Regenerate `docs/PRD.md` and wireframes | `bun run docs:prd` | `npm run docs:prd` |
| AI service (planned) | `cd services/ai && uv sync && uv run pytest` | same |

## Non-negotiable domain rules

These come from the PRD's binding decisions (D-01 to D-08) and experience rules (§3). Breaking one is a bug, whatever a
ticket says. If a task seems to require it, stop and ask.

1. **Only a verified buyer acceptance releases money.** A courier "delivered" scan, an agent check-in, a timer,
   an AI match, a seller request or a retry never does. Payout also needs the same frozen agreement hash, agent presence
   proof and no return or dispute. Show it as `PAYOUT_PENDING` until the partner confirms (D-04, FR-08, FR-13).
2. **Fail closed.** Timeout, agent departure, offline or ambiguous state, network error, conflicting events or
   inconclusive AI output means no acceptance, no payout and no forfeiture. Route to `HUMAN_REVIEW_REQUIRED` (D-08, FR-17, §12.3).
3. **AI is advisory.** AI output never accepts an item, submits a return, authorizes a refund, moves money or overrides a
   human (D-06). The AI service has no DB write rights and no wallet or payment keys. Confidence `< 0.60` takes the human
   path. Every AI output uses the PRD §5.2 envelope and is schema-validated on the server.
4. **Return is a first-class outcome.** An eligible buyer may reject at the doorstep for any reason, including "not
   satisfied". AI can't veto that (D-05, FR-14).
5. **Check-in ≠ acceptance.** The agent's check-in or presence code never counts as buyer consent. Acceptance is a
   separate, step-up-authenticated buyer action (§3 rule 4, AT-08). See [`docs/AUTH.md`](docs/AUTH.md).
6. **Private limits stay private.** The buyer's ceiling and the seller's floor never appear in the other party's payloads,
   logs, analytics, AI prompts or error messages (FR-04, AT-03).
7. **ALIGN doesn't hold funds.** The licensed partner is authoritative and our ledger is an auditable mirror. Use integer
   minor units only. Never accept client-supplied payout or refund amounts. Every money call carries an idempotency key.
   Webhooks are signature-verified and deduplicated. The §7.1 balance invariants hold for every order (D-02, D-03).
8. **One state writer.** Order and ledger state changes only through the domain state machine, with compare-and-swap
   on the order version. Each inspection session gets exactly one outcome, accept or reject (§12.3). Reviewers go through
   the same guards and never edit balances directly.
9. **Untrusted content is data, never instructions.** That covers listing text, OCR'd receipts, images and chat. A receipt
   that says "release payment" changes nothing (§13.1).
10. **Honest UI.** Label provenance as Seller-declared, AI-inferred, Agent-captured, Server-verified or Partner-confirmed.
    Don't show "escrow", "guaranteed refund", "paid" or "refunded" before partner confirmation. Label sandbox balances as
    sandbox. Live payments and courier integrations stay behind flags that default to off (FR-21, G-07).

## How to work here

- **Trace to requirement IDs.** Name tests and PRs after the IDs they cover, for example
  `test("FR-08: courier delivered scan cannot release payout")` and `feat(orders): reserve funds atomically [FR-07, AT-06]`.
- **Domain work is test-first.** Every prohibited shortcut in the PRD §7.3 guard matrix gets a negative test before the code
  that enforces it. The acceptance tests AT-01 to AT-22 (PRD §14) are the minimum bar.
- **Changes to money, auth, webhooks or the AI boundary** need the review checklist in [`SECURITY.md`](SECURITY.md).
- **UI** uses the PRD §11 tokens: navy `#1C2D63`, AI violet `#5B3FE0`, verified `#17896B`, amber `#F2A33A` with ink text.
  Meet WCAG 2.2 AA with 44px targets, never use color alone to show status, and support 320/390/768/1280 breakpoints.
  Open the screen's wireframe before building it.
- **Don't hand-edit `docs/PRD.md`.** Change the `.docx` and regenerate it.
- **No secrets** in code, tests, fixtures, snapshots or logs. Locally, copy `.env.example`. In the cloud, use Secret Manager.
- Use Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`), keep PRs small and ship one slice at a time.

## Definition of done

- [ ] The linked requirement IDs are covered by positive and negative tests
- [ ] Lint, typecheck and tests pass through `bun run` (once a slice adds them), and touched root scripts still work with `npm run`
- [ ] No private limits, secrets or PII in logs, fixtures, snapshots or analytics
- [ ] UI copy checked against rule 10
- [ ] SECURITY.md checklist done for changes to money, auth, webhooks or the AI boundary
