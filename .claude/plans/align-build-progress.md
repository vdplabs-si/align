# ALIGN build loop: progress ledger

The loop appends iteration rows. **Only the human owner fills in the "Signed off" column** (or says "continue").

## Slice status

| #   | Slice                | Branch                      | Status                                                                                             | Signed off                         |
| --- | -------------------- | --------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------- |
| 1   | Domain contract      | `build/slice-1-domain`      | built; awaiting owner review of the judge (`judge-baseline` tag)                                   |                                    |
| 2   | AI service           | `build/slice-2-ai`          | built; 11 blocking review findings fixed (3ba9517); iteration PASS                                 | owner said "continue" (2026-11-20) |
| 3   | Marketplace journey  | `build/slice-3-marketplace` | built: trade service (negotiation, frozen agreement) b833ff5; 6/6 IDs; screens/e2e on slice 8      |                                    |
| 4   | Wallet (sandbox)     | `build/slice-4-wallet`      | payment core built: 6/6 IDs; screens/e2e on slice 8                                                |                                    |
| 5   | Courier and doorstep | `build/slice-5-doorstep`    | doorstep service built: 11/11 IDs; screens/e2e on slice 8                                          |                                    |
| 6   | Payout and refund    | `build/slice-6-settlement`  | built e8dbaac; security review: 0 blocking, 3 medium fixed (b7eabc8); 6/6 IDs                      |                                    |
| 7   | Reviewer and ops     | `build/slice-7-reviewer`    | built 9c699c1: cases, appeals, timeline, AI advisor; 4/4 IDs                                       |                                    |
| 8   | Prototype release    | `build/slice-8-release`     | built: all screens, e2e + axe PASS, 24/24 IDs; AlloyDB contract + baseline migration (packages/db) |                                    |

## Slice 1 task queue

- [x] 1.1 Workspace and judge: `packages/domain` scaffold (TypeScript strict, `bun test`), `scripts/verify.mjs`, `verify` root script
- [x] 1.2 Money and ledger: integer paise; wallet mirror; reserve, payout and refund; §7.1 invariants [AT-06, AT-17, AT-21, FR-07]
- [x] 1.3 Negotiation and agreement: 4-round cap, private limits never in the counterparty view; canonical hash [AT-03, AT-04, FR-04, FR-05]
- [x] 1.4 Order state machine: §7.2 states and §7.3 guards; payout only on verified acceptance [AT-07, AT-09, AT-10, FR-08]
- [x] 1.5 Inspection session: check-in ≠ acceptance; one outcome per session; handback; fail closed [AT-08, AT-11–14, AT-16, FR-12, FR-14, FR-15, FR-17]
- [x] 1.6 Security-review fixes (8 blocking): runtime amount validation; order-minted payout/refund authorizations; provider boundary with frozen, registered events; payload-fingerprint dedupe; unknown events queued; invariants (incl. conservation) on every mutation; hardened judge

## Iteration log

| Iter | Slice.task                                                                         | IDs covered | Tests             | Coverage | Judge                                                          | Commit                    |
| ---- | ---------------------------------------------------------------------------------- | ----------- | ----------------- | -------- | -------------------------------------------------------------- | ------------------------- |
| 0    | baseline                                                                           | none        | 0                 | n/a      | n/a (no code yet)                                              | f9a9bc0                   |
| 1    | 1.1–1.5                                                                            | 22/22       | 109               | 96.2%    | PASS (old judge); security review: BLOCKING 2 + 6              | (folded into iteration 2) |
| 2    | 1.6 fix attempt 1                                                                  | 22/22       | 132               | 96.8%    | iteration PASS (exit 3); slice gate waits for `judge-baseline` | 1d9591f                   |
| 3    | 2.1 AI service + judge Python support                                              | 5/5         | 33                | 99.1%    | iteration PASS (exit 3); review: BLOCKING 11                   | 4dab30c                   |
| 4    | 2.2 review fixes (AI pipeline + judge hardening)                                   | 5/5         | 72                | 98.2%    | iteration PASS (exit 3)                                        | 3ba9517                   |
| 5    | 3.1 web scaffold, sessions, authz matrix, listing rules                            | 3/6         | 26                | n/a      | iteration PASS (exit 3); review: BLOCKING 2                    | 6bbbb42                   |
| 6    | 3.2 review fixes (keep-list scrubber, authz, sessions)                             | 3/6         | 39                | n/a      | iteration PASS (exit 3)                                        | 5bad91f                   |
| 7    | 4.1 signed webhooks, sandbox provider, CAS wallet service                          | 6/6         | 50                | n/a      | iteration PASS (exit 3)                                        | e8e2b91                   |
| 8    | 5.1 doorstep service: inspection token, device-signed custody, presence            | 11/11       | 63                | n/a      | iteration PASS (exit 3)                                        | see git log               |
| 9    | 3.3 trade service: negotiation + frozen agreement, audit log                       | 6/6         | 47                | n/a      | iteration PASS (exit 3)                                        | b833ff5                   |
| 10   | 6.1 settlement orchestration, labels, ops alerts                                   | 6/6         | 84                | n/a      | iteration PASS; review: 0 blocking, 3 medium                   | e8dbaac                   |
| 11   | 6.2 review fixes: write-ahead record, guarded retries, lost-write retries          | 6/6         | 89                | n/a      | iteration PASS (exit 3)                                        | b7eabc8                   |
| 12   | 7.1 review cases, appeals, role-scoped timeline, AI advisor                        | 4/4         | 173 (web+ai)      | n/a      | iteration PASS (exit 3)                                        | 9c699c1                   |
| 13   | 8.1 all screens, e2e journeys, axe at 4 widths, release flags, judge e2e/a11y gate | 24/24       | 305 unit + 16 e2e | n/a      | iteration PASS on all but judge-baseline; e2e PASS, a11y PASS  | 3051824                   |
| 14   | 8.2 AlloyDB contract (Prisma 8 RC, pgvector) + baseline migration, docs            | 24/24       | same              | n/a      | migration check PASS; not applied (cluster unreachable)        | see git log               |

## Open follow-ups from reviews (non-blocking, scheduled)

- AlloyDB: authorize the laptop network or run the AlloyDB Auth Proxy (port 5433 is open, 5432 is blocked), then `bun run db:migrate`; then Prisma repositories behind the existing repository interfaces, with tests against the dev cluster.
- Slice 6 L5: record the webhook inbox entry in the same transaction as the apply (Prisma transaction), and flag the order on a failed apply.
- Slice 6 L6: compare the stored provider reference on settlement webhooks; key settlement records by (order, kind) in storage (done in the contract).
- Slice 6 M2 remainder: pass the domain authorization to the partner adapter on the first call.
- e2e/a11y for slices 3–7 run from the slice 8 branch (screens live there).

- Slice 3 M8: nonce-based CSP via Next middleware (with the first UI routes).
- Slice 3 L1: separate `stepUpAt` from sign-in time; acceptance step-up single-use and nonce-bound (slice 5).
- Slice 3 L2: enforce the same-origin check once in middleware for all non-GET `/api` routes.
- Slice 3 L3/L4: key id and per-purpose secrets; HMAC-based PIN comparison.
- Slice 3 L5/L6/L7: split `order.handback` into reject/custody; named service identities; add "change payout/refund details" action with step-up.
- Slice 3 L9: keep AI provenance server-side and record it with each published version.
- Slice 3 L11: Permissions-Policy, COOP and CORP headers.
- Slice 2 M6/M7/M8 and L-items not yet done: evidence-to-requirement map from apps/web DTOs, AST-based test-name check.
