# ALIGN build loop: progress ledger

The loop appends iteration rows. **Only the human owner fills in the "Signed off" column** (or says "continue").

## Slice status

| # | Slice | Branch | Status | Signed off |
| --- | --- | --- | --- | --- |
| 1 | Domain contract | `build/slice-1-domain` | in progress | |
| 2 | AI service | `build/slice-2-ai` | not started | |
| 3 | Marketplace journey | `build/slice-3-marketplace` | not started | |
| 4 | Wallet (sandbox) | `build/slice-4-wallet` | not started | |
| 5 | Courier and doorstep | `build/slice-5-doorstep` | not started | |
| 6 | Payout and refund | `build/slice-6-settlement` | not started | |
| 7 | Reviewer and ops | `build/slice-7-reviewer` | not started | |
| 8 | Prototype release | `build/slice-8-release` | not started | |

## Slice 1 task queue

- [ ] 1.1 Workspace and judge: `packages/domain` scaffold (TypeScript strict, `bun test`), `scripts/verify.mjs` with boundary checks, `verify` root script
- [ ] 1.2 Money and ledger: integer minor-unit `Money`; wallet mirror; reserve, payout and refund postings; §7.1 invariants [AT-06, AT-17, AT-21, FR-07]
- [ ] 1.3 Negotiation and agreement: 4-round cap, private ceiling and floor never in the counterparty view; canonical agreement hash; approvals invalidated on change [AT-03, AT-04, FR-04, FR-05]
- [ ] 1.4 Order state machine: §7.2 states and §7.3 guard matrix; payout only on verified acceptance [AT-07, AT-09, AT-10, FR-08]
- [ ] 1.5 Inspection session: check-in ≠ acceptance; one outcome per session; reject and handback; fail closed [AT-08, AT-11–14, AT-16, FR-12, FR-14, FR-15, FR-17]

## Iteration log

| Iter | Slice.task | IDs covered | Tests | Coverage | Judge | Commit |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | baseline | none | 0 | n/a | n/a (no code yet) | (baseline commit) |
