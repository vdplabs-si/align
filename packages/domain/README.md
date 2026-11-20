# @align/domain: domain core

Pure TypeScript implementation of PRD §7: money, the wallet ledger mirror, negotiation, the frozen agreement and the
order/doorstep state machine. No I/O, no framework; `apps/web` calls it and persists the results.

## Modules

| File                       | What it does                                                                                                                                                                                                                 | Key requirements                         |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `src/money.ts`             | `Paise`: non-negative integer minor units, validated at runtime on every entry point                                                                                                                                         | AGENTS.md rule 7                         |
| `src/ledger.ts`            | Wallet mirror: top-ups credit only on verified provider events (once each, fingerprint-checked), atomic reservations, payout/refund exclusivity, reconciliation queue, invariants (incl. money conservation) on every change | FR-06, FR-07, AT-06, AT-16, AT-17, AT-21 |
| `src/provider-boundary.ts` | `markVerified`: validates, freezes and registers provider events. Import only from the webhook module, via `@align/domain/provider-boundary`                                                                                 | SECURITY.md "Money"                      |
| `src/authorization.ts`     | Payout/refund authorizations. Minted only by the order machine; not exported from the package                                                                                                                                | FR-08, FR-13                             |
| `src/negotiation.ts`       | 4 alternating rounds; private ceiling and floor never in the counterparty's view or errors                                                                                                                                   | FR-04, AT-03                             |
| `src/agreement.ts`         | Canonical SHA-256 agreement hash; any change clears approvals; frozen once both parties approve                                                                                                                              | FR-05, AT-04                             |
| `src/order.ts`             | §7.2 state machine with §7.3 guards: check-in is presence only; acceptance needs the buyer, step-up, nonce, frozen hash, attestation and agent presence; conflicts and interruptions fail closed                             | FR-08, FR-12, FR-14, FR-15, FR-17        |

## Commands

From the repository root:

```bash
bun run --cwd packages/domain test        # 132 tests
bun run --cwd packages/domain typecheck   # strict TypeScript 7
bun run verify --slice 1 --iteration      # the build judge for this slice (on build/slice-1-domain)
```

## Using it

```ts
import { openWallet, placeOrder, transition } from "@align/domain";
import { markVerified } from "@align/domain/provider-boundary"; // webhook module only
```

Every function returns a `Result` (`{ ok: true, value }` or `{ ok: false, error }`) instead of throwing for business
outcomes. Each error has a stable `reason` code, and an `alert: "operations"` flag when the attempt itself needs
escalation.
