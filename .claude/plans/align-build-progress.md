# ALIGN build loop: progress ledger

The loop appends iteration rows. **Only the human owner fills in the "Signed off" column** (or says "continue").

## Slice status

| # | Slice | Branch | Status | Signed off |
| --- | --- | --- | --- | --- |
| 1 | Domain contract | `build/slice-1-domain` | built; awaiting owner review of the judge (`judge-baseline` tag) | |
| 2 | AI service | `build/slice-2-ai` | built (4dab30c); iteration PASS; independent review running | |
| 3 | Marketplace journey | `build/slice-3-marketplace` | blocked: needs AlloyDB dev cluster connection from the owner | |
| 4 | Wallet (sandbox) | `build/slice-4-wallet` | not started | |
| 5 | Courier and doorstep | `build/slice-5-doorstep` | not started | |
| 6 | Payout and refund | `build/slice-6-settlement` | not started | |
| 7 | Reviewer and ops | `build/slice-7-reviewer` | not started | |
| 8 | Prototype release | `build/slice-8-release` | not started | |

## Slice 1 task queue

- [x] 1.1 Workspace and judge: `packages/domain` scaffold (TypeScript strict, `bun test`), `scripts/verify.mjs`, `verify` root script
- [x] 1.2 Money and ledger: integer paise; wallet mirror; reserve, payout and refund; §7.1 invariants [AT-06, AT-17, AT-21, FR-07]
- [x] 1.3 Negotiation and agreement: 4-round cap, private limits never in the counterparty view; canonical hash [AT-03, AT-04, FR-04, FR-05]
- [x] 1.4 Order state machine: §7.2 states and §7.3 guards; payout only on verified acceptance [AT-07, AT-09, AT-10, FR-08]
- [x] 1.5 Inspection session: check-in ≠ acceptance; one outcome per session; handback; fail closed [AT-08, AT-11–14, AT-16, FR-12, FR-14, FR-15, FR-17]
- [x] 1.6 Security-review fixes (8 blocking): runtime amount validation; order-minted payout/refund authorizations; provider boundary with frozen, registered events; payload-fingerprint dedupe; unknown events queued; invariants (incl. conservation) on every mutation; hardened judge

## Iteration log

| Iter | Slice.task | IDs covered | Tests | Coverage | Judge | Commit |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | baseline | none | 0 | n/a | n/a (no code yet) | f9a9bc0 |
| 1 | 1.1–1.5 | 22/22 | 109 | 96.2% | PASS (old judge); security review: BLOCKING 2 + 6 | (folded into iteration 2) |
| 2 | 1.6 fix attempt 1 | 22/22 | 132 | 96.8% | iteration PASS (exit 3); slice gate waits for `judge-baseline` | 1d9591f |
| 3 | 2.1 AI service + judge Python support | 5/5 | 33 | 99.1% | iteration PASS (exit 3); review pending | 4dab30c |
