# ALIGN build loop: runbook

| | |
| --- | --- |
| Started | 2026-11-20 |
| Pattern | `sequential` (PRD §15 slices in order, plan → build → judge per iteration) |
| Mode | `safe` (`ECC_HOOK_PROFILE=strict` in `.claude/settings.json`) |
| Scope | Full prototype: slices 1–8 |
| Runs | In the interactive Claude Code session (not headless) |
| Acceptance contract | [`align-acceptance.json`](align-acceptance.json) (**human-owned**) |
| Progress ledger | [`align-build-progress.md`](align-build-progress.md) (loop writes results; human flips sign-off) |

**After any context compaction, re-read this file, the progress ledger and `AGENTS.md` before continuing.**

## 1. Goal and stop conditions

**Done per slice (machine-decidable):** `bun run verify --slice N` exits 0 on the slice branch, **and** the independent
reviewer reports no CRITICAL or HIGH findings. `verify` checks:
1. typecheck and lint are clean for the slice's workspaces
2. every test passes
3. every ID in `require` appears in a passing, non-skipped test title under `testPaths`
4. the coverage floor is met where set
5. E2E and axe checks pass where `e2e` or `a11y` is set
6. the boundary checks in §3 pass

**Loop stops (and waits for you) when any of these happens:**

| Trigger | Action |
| --- | --- |
| A slice passes its acceptance | Commit, write the ledger row, **pause for your sign-off** |
| The judge fails 3 times in a row in one iteration, or the same root cause comes back twice | Stop, report the failure and root cause, ask |
| A slice takes more than 8 iterations | Stop, report the drift, propose a re-scope |
| A non-negotiable rule in AGENTS.md conflicts with the task, or a requirement is ambiguous beyond §6 | Stop and ask; never guess |
| Something needs live credentials, a real provider, network installs beyond the package registry, or a destructive git action | Stop and ask |
| Slice 8 is signed off | **The loop ends** |

## 2. Branch and checkpoint strategy

The repo already exists: the owner's branch is **`dev`**, tracking `origin` (github.com/vdplabs-si/align).

- **The loop never commits on `dev` and never pushes.** Merging, pushing and PRs into `dev` are the owner's call.
- Slice branches are **stacked**: `build/slice-1-domain` is cut from `dev`; each later slice is cut from the previous,
  signed-off slice branch. If the owner merges a slice into `dev` first, the next slice is cut from `dev` instead.
- The first commit on slice 1 adds the loop files, and is tagged **`loop-baseline`** (a local tag only). The judge
  checks the acceptance contract with `git diff --exit-code loop-baseline -- .claude/plans/align-acceptance.json`.
  When the owner changes the contract, they commit it and move the tag (`git tag -f loop-baseline`).
- Each iteration whose checks pass makes **one local commit** on the slice branch: Conventional Commits naming the IDs, e.g.
  `feat(domain): fail closed on conflicting inspection outcome [AT-14, FR-17]`. Run `/verify` immediately before
  committing any code change.
- **Judge approval:** `scripts/verify.mjs` is written by the loop, so it is untrusted until the owner reviews it and the
  files it relies on (listed in its `PROTECTED` array), then runs `git tag judge-baseline`. Until then the slice gate fails
  on "judge approved by owner". After that, any change to a protected file fails the judge until the owner re-reviews
  it and moves the tag (`git tag -f judge-baseline`).
- **Judge exit codes:** 0 = slice PASS, 3 = iteration PASS with pending items, 1 = FAIL, 2 = usage error. An iteration
  may be committed on 0 or 3; a slice is done only on 0.
- **Commit identity:** `git -c user.name="Pitani" -c user.email="durgaprasad.pitani@bs.nttdata.com" commit ...`
  (the owner chose this on 2026-11-20). The owner's git config is never modified.
- **Never** push, force-push, rebase, amend signed-off commits, delete branches or touch `dev`.
- Rollback: `git switch dev && git branch -D <slice-branch>` discards a slice; `git revert <sha>` undoes one iteration.

## 3. Boundaries: what the loop must NOT do (judge-enforced where possible)

- Edit `.claude/plans/align-acceptance.json`, `docs/PRD.md`, the PRD `.docx`, or the non-negotiable rules in `AGENTS.md`.
  *(The judge diffs the acceptance file against the `loop-baseline` tag.)*
- Delete, skip or weaken tests to get to green: no `.skip`, `.only`, `.todo`, `xit`, `test.fixme`, `pytest.mark.skip`
  or `xfail`, and no deleted test files on the slice branch. *(Checked by the judge.)*
- Add `@ts-ignore`, `@ts-expect-error`, `eslint-disable`, `# type: ignore` or `# noqa`. *(Checked by the judge.)*
- Call live payment, courier or model APIs; add real credentials; set `PAYMENTS_LIVE_ENABLED` or `COURIER_LIVE_ENABLED` to true.
- Let any code path release money other than through the domain guard (AGENTS.md rules 1–10).

## 4. Iteration protocol

```text
PLAN  → choose the next unchecked task for the slice from the ledger; write the failing tests first, titled with IDs
BUILD → write the minimum code that makes them pass; follow AGENTS.md
CLEAN → separate cleanup pass: remove dead code and over-defensive noise, keep behaviour and tests
JUDGE → (a) `bun run verify --slice N`. Its exit code is final.
        (b) a fresh-context reviewer subagent sees only the diff, AGENTS.md and the contract, never the build reasoning:
            typescript-reviewer or python-reviewer, plus security-reviewer for money, auth, webhook or AI-boundary code
        Installs: in this OneDrive checkout bun's hardlink backend silently drops files (package bin/
        folders came out empty). Use `bun install --backend=copyfile` if tool paths go missing.
        Launch reviewer subagents with `model: opus`: their definitions pin `claude-sonnet-4-6`, which this
        environment's API gateway rejects (403, seen 2026-11-20).
FIX   → handle every CRITICAL and HIGH finding, then JUDGE again (counts toward the 3-try cap)
SAVE  → /verify → git commit → append a ledger row (iteration, IDs, test count, coverage, commit sha)
```

## 5. Slices (PRD §15)

| # | Slice | Delivers | Key IDs |
| --- | --- | --- | --- |
| 1 | Domain contract | `packages/domain`: order, wallet and inspection state machines; §7.3 guards; §7.1 ledger invariants in minor units; agreement canonical hash; 4-round negotiation with private limits; fail-closed conflicts. Pure TypeScript, `bun test`. Plus `scripts/verify.mjs` (the judge). | AT-03, 04, 06–14, 16, 17, 21 |
| 2 | AI service | `services/ai` (FastAPI, uv): roles A1–A8 behind a model-adapter interface with a **deterministic demo model** (no keys); §5.2 envelope; validate → authorize → confidence gate (<0.60 → human) → strip unknown fields; one repair attempt; injection screening; OIDC caller check stub | AT-01, 18, FR-03, 11, 18 |
| 3 | Marketplace journey | `apps/web` (Next.js): sandbox sign-in per role, listing studio (W04), discovery and results (W01–W02), evidence-first product page (W03), offer composer (W05), guarded negotiation (W06), agreement compiler (W07). **AlloyDB via Prisma 8 RC** (dev cluster; owner provides connection details) | AT-02, 03, 04, FR-01, 02, 05 |
| 4 | Wallet (sandbox) | Payment-provider interface plus a **SandboxProvider** with HMAC-signed webhooks and an inbox with deduplication; top-up stays pending until verified; atomic reservation; statement; W08, W09, M02 with SANDBOX labels | AT-05, 06, 15, FR-06, 07, 21 |
| 5 | Courier and doorstep | Agent app (W11), inspection session with nonce, check-in ≠ acceptance, buyer doorstep W12–W14 and M01/M04, handback custody, offline and interruption fail closed | AT-08–14, FR-10, 12, 15, 17 |
| 6 | Payout and refund | Gated release request, PAYOUT_PENDING → SELLER_PAID only on a verified webhook plus ledger match, refund flow, reconciliation, W15 | AT-07, 16, 17, 21, FR-13, 16 |
| 7 | Reviewer and ops | W17 review queue, decisions through guards, audit viewer, exception queues, full cross-role 403 matrix, injection red-team tests | AT-18, 22, FR-01, 20 |
| 8 | Prototype release | W16 timeline, W18 dashboard, M03; seed demo data; E2E for the happy path and the reject-and-return path; a11y sweep at 320/390/768/1280; README run guide; all of AT-01 to AT-22 traced | All AT, FR-19, 22 |

## 6. Decisions settled before launch

These answer the questions the loop would otherwise stop on. Change any of them here, as the human owner, before the slice that uses it.

| Topic | Decision for the prototype |
| --- | --- |
| Identity (AUTH-1/2) | **Sandbox identity provider**: seeded demo users per role and a signed `__Host-` session cookie behind the same AuthZ interface as AUTH.md. An Identity Platform adapter comes later. |
| Step-up (AUTH-4) | 300 s re-confirm (sandbox: re-enter demo PIN) before acceptance and wallet actions |
| Database (owner decision, 2026-11-20) | **AlloyDB for PostgreSQL only**, for relational data **and** the vector store (pgvector embeddings in AlloyDB, no separate vector DB). **Prisma ORM** with schema-driven migrations; no hand-written SQL scripts. |
| Prisma version (owner decision) | **Prisma 8 release candidate** for its native pgvector column type. Pin one exact RC at slice 3 start and upgrade RCs only deliberately (breaking changes between RCs). If an operation (e.g. a similarity query or vector index) still can't be expressed through Prisma, stop and ask; don't fall back to raw SQL on your own. |
| Dev and test database (owner decision) | A **cloud AlloyDB dev cluster** on GCP (no local AlloyDB: Docker isn't installed). The owner provides connection details at slice 3; they live only in an untracked `.env.local` or Secret Manager and are never committed. Tests isolate themselves with a per-run schema and clean up after. |
| Payments | SandboxProvider only, HMAC-SHA256 webhooks, integer paise; `PAYMENTS_LIVE_ENABLED=false` |
| Courier | Simulated courier and agent assignment; agent offline events signed with a device key (ECDSA, WebCrypto) |
| AI models | Deterministic demo model per role, labeled "demo model" in the UI; the provider interface is ready for a real model later |
| UI | Next.js App Router, React Server Components, Tailwind CSS with the PRD §11 tokens as CSS variables; WCAG 2.2 AA |
| Testing | `bun test` (domain, web logic), pytest + ruff (AI service), Playwright (Chromium already installed) + `@axe-core/playwright` |
| Language | English strings, kept in one module ready for localization |
| Reviewer access to private limits (AUTH-5) | Denied in the prototype |

## 7. Monitoring and control

| Want to... | Do this |
| --- | --- |
| See loop status | `/loop-status` in this session, or from another terminal: `npx --package ecc-universal ecc loop-status --json` |
| See progress | Open `.claude/plans/align-build-progress.md`, or run `git log --oneline --all` |
| Run the judge yourself | `bun run verify --slice 1` (exists from slice 1, iteration 1) |
| Pause | Interrupt (Esc) at any point. The state is in git and the ledger. |
| Resume after a break or compaction | Say "continue the build loop". I re-read this runbook and the ledger. |
| Sign off a slice | Review the branch diff (`git diff dev...build/slice-1-domain`; for later slices, diff against the previous slice branch), then say "continue" or give feedback |
| Abort | Say "stop the loop". Nothing is pushed; branches stay for inspection. |
