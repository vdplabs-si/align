# Authentication and Authorization: ALIGN

**Status: proposed design, not yet built.** It's derived from PRD §6, §7.3, §9.2, §12 and §13. Items marked **OPEN**
need an owner decision before the slice that depends on them (see [Open decisions](#open-decisions)).

## Principles

1. **The server decides.** `apps/web` authorizes every read of private data and every state transition on the server
   (FR-01). Hiding a button isn't a control.
2. **Deny by default.** No action is allowed without an explicit rule.
3. **Role plus relationship.** Having the `buyer` role isn't enough: you must be the buyer on _this_ order. Each check
   covers actor, role, action, resource and current state.
4. **Explicit, fresh consent.** Irreversible or money-affecting actions require step-up authentication.
5. **Machines aren't users.** Services, webhooks and AI have their own identities and never act on a user's behalf.
6. **Audit every mutation**, including denied attempts.

## Principals

| Principal          | Authenticates with                                                                                               | Notes                                                                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Visitor            | Nothing                                                                                                          | Can browse listings and evidence reports only (PRD §9.2)                                                                                    |
| Buyer / Seller     | Identity Platform end-user sign-in (**OPEN** AUTH-1)                                                             | One account can be buyer on one trade and seller on another. KYC is done by the payment partner; ALIGN stores only the partner's KYC status |
| Delivery agent     | Account provisioned by or for the courier partner, bound to a carrier ID; device-bound session (**OPEN** AUTH-2) | No self sign-up. Sees only assigned tasks                                                                                                   |
| Reviewer / support | Workforce SSO with mandatory MFA                                                                                 | Can't impersonate anyone                                                                                                                    |
| Payment ops        | Workforce SSO with mandatory MFA; a separate role from reviewer                                                  | Handles reconciliation and provider escalation                                                                                              |
| `apps/web`         | Its Cloud Run service account                                                                                    | The only holder of DB write and payment-provider credentials                                                                                |
| `services/ai`      | Its Cloud Run service account. Accepts only OIDC ID tokens from the `apps/web` service account (IAM invoker)     | No DB, no payment keys, never receives user tokens                                                                                          |
| Payment provider   | Per-request webhook signature plus timestamp tolerance                                                           | Not a session                                                                                                                               |
| Async workers      | OIDC tokens from a dedicated service account (Pub/Sub push, Cloud Tasks)                                         | Endpoints verify the audience and the service-account email                                                                                 |

## Sessions

- The client signs in with the Identity Platform SDK and posts the ID token once to `POST /api/auth/session`. The server
  verifies the signature, audience, issuer, expiry and revocation, then sets a session cookie: `__Host-` prefix, `Secure`,
  `HttpOnly`, `SameSite=Lax`, short-lived (**OPEN** AUTH-3).
- Every API request verifies the session on the server. Sensitive routes also check revocation. Never trust a role or
  user ID sent by the client.
- **CSRF:** `SameSite` plus a per-session CSRF token or a strict `Origin` check on every state-changing route.
- Sign-out, role changes and account suspension revoke sessions.
- Roles live on the server (`RoleAssignment`, PRD §12.1). They may be mirrored into custom claims for UI hints, but
  authorization decisions always read the database.

## Step-up authentication

Required for:

- Buyer acceptance, which authorizes release
- Starting a wallet top-up
- Changing a refund destination or payout details
- A reviewer's money-affecting resolution

The rules:

- Step-up requires a recent re-authentication: `auth_time` within `STEP_UP_MAX_AGE_SECONDS` (default 300; **OPEN** AUTH-4).
- It happens on the buyer's own device. The agent never holds, sees or relays the buyer's credentials.
- Financial OTPs belong to the payment partner's flow. No ALIGN screen or assistant asks for or relays them (PRD §5.3).

## Doorstep: check-in vs acceptance

This is ALIGN's most important authorization boundary (PRD §3 rule 4, D-04, FR-10, FR-12, AT-08, AT-09).

|                 | Agent check-in (presence)                                        | Buyer acceptance                                                               |
| --------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Who             | The agent assigned to this shipment                              | The buyer on this order                                                        |
| Proves          | The agent and the parcel are with the buyer                      | The buyer inspected the item and accepts the frozen promise                    |
| Mechanism       | Agent session, parcel scan and the check-in code the buyer shows | Buyer session, step-up, explicit attestation and the session nonce             |
| Effect          | `AGENT_ARRIVED`, so the agent can start `INSPECTION_IN_PROGRESS` | `BUYER_ACCEPTED`, then payout is **requested** (`PAYOUT_PENDING`)              |
| Releases money? | **Never**                                                        | Only through the server guard, and only marked paid after partner confirmation |

**Inspection session.** When the agent starts an inspection, the server creates an `InspectionSession`. It's signed and
short-lived, and bound to `{orderId, inspectionSessionId, agreementHash, agentId, buyerId, expiresAt}` with a single-use
nonce. An accept or reject request must carry:

- a valid buyer session (accept also requires step-up)
- the session nonce
- the agreement hash, which must equal the frozen version

The server must also see the agent's presence as still valid. The first valid decision wins through compare-and-swap. A
conflicting second decision goes to `HUMAN_REVIEW_REQUIRED` (PRD §12.3, AT-14). Expiry, agent departure or lost
connectivity never produce acceptance (D-08).

**Handback.** It takes two halves: the buyer's rejection (buyer session) and the agent's custody event (agent session
plus parcel scan). Both are needed to reach `RETURN_IN_AGENT_CUSTODY`. If either is missing or fails, the order goes to
`RETURN_EXCEPTION` and payout stays blocked (FR-15, AT-13).

**Offline agent.** The agent app signs custody events with a device-bound key and syncs them later. Unverified events
never unlock payout (PRD §13.1, **OPEN** AUTH-6).

## Permission matrix

Built from PRD §7.3 and §12.2.

- "✅ own" means the caller has the required relationship to the resource, plus the listed preconditions.
- ❌ means a 403 response, no mutation and an audit entry.

| Action / endpoint                                                                                                                    | Buyer                                 | Seller                                     | Agent                       | Reviewer                                                      | Pay ops                              | Server internal                           |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- | ------------------------------------------ | --------------------------- | ------------------------------------------------------------- | ------------------------------------ | ----------------------------------------- |
| Browse listings and evidence reports                                                                                                 | ✅ (anonymous OK)                     | ✅                                         | ❌                          | ✅ read                                                       | ❌                                   |                                           |
| `POST /api/ai/intent`                                                                                                                | ✅                                    | ❌                                         | ❌                          | ❌                                                            | ❌                                   |                                           |
| `POST /api/listings`, `/photos`                                                                                                      | ❌                                    | ✅ own listing                             | ❌                          | ❌                                                            | ❌                                   |                                           |
| `GET /api/trades/{id}` (negotiation and agreement view; own private limit only)                                                      | ✅ party                              | ✅ party                                   | ❌                          | ❌                                                            | ❌                                   |                                           |
| `POST /api/trades/{id}/offers`                                                                                                       | ✅ party, round ≤ 4                   | ✅ party, round ≤ 4                        | ❌                          | ❌                                                            | ❌                                   |                                           |
| `POST /api/trades/{id}/agreement` (propose or revise terms; clears both approvals)                                                   | ✅ party, price agreed, not frozen    | ✅ party, price agreed, not frozen         | ❌                          | ❌                                                            | ❌                                   |                                           |
| `POST /api/trades/{id}/agreement/accept`                                                                                             | ✅ party, current version             | ✅ party, current version                  | ❌                          | ❌                                                            | ❌                                   |                                           |
| `POST /api/wallet/top-ups`                                                                                                           | ✅ own wallet, step-up                | ❌                                         | ❌                          | ❌                                                            | ❌                                   |                                           |
| `GET /api/wallet/statement`                                                                                                          | ✅ own                                | ❌ (sees payout status of own orders only) | ❌                          | ✅ case-scoped read                                           | ✅ read                              |                                           |
| `POST /api/orders`                                                                                                                   | ✅ own agreed trade                   | ❌                                         | ❌                          | ❌                                                            | ❌                                   |                                           |
| `POST /api/orders/{id}/dispatch`                                                                                                     | ❌                                    | ✅ own, `FUNDS_LOCKED`                     | ❌                          | ❌                                                            | ❌                                   |                                           |
| `POST /api/orders/{id}/agent/check-in`                                                                                               | ❌                                    | ❌                                         | ✅ assigned                 | ❌                                                            | ❌                                   |                                           |
| `POST /api/orders/{id}/inspection/start`                                                                                             | ❌                                    | ❌                                         | ✅ assigned, checked in     | ❌                                                            | ❌                                   |                                           |
| `POST /api/orders/{id}/inspection/evidence`                                                                                          | ✅ own, session active                | ❌                                         | ✅ assigned, session active | ❌                                                            | ❌                                   |                                           |
| `POST /api/orders/{id}/accept`                                                                                                       | ✅ own, step-up, nonce, agent present | ❌                                         | ❌                          | ❌                                                            | ❌                                   |                                           |
| `POST /api/orders/{id}/return/handback`                                                                                              | ✅ own (reject)                       | ❌                                         | ✅ assigned (custody)       | ❌                                                            | ❌                                   |                                           |
| `POST /api/orders/{id}/payout/request`                                                                                               | ❌                                    | ❌                                         | ❌                          | ❌                                                            | ❌                                   | ✅ only after a verified acceptance       |
| `POST /api/orders/{id}/refund/request`                                                                                               | ❌                                    | ❌                                         | ❌                          | ❌                                                            | ❌                                   | ✅ only after the return/cancel milestone |
| `POST /api/providers/webhook`                                                                                                        |                                       |                                            |                             |                                                               |                                      | Provider signature only                   |
| `GET /api/orders/{id}/timeline` (same agreement and money state for both parties; wallet for the buyer only; no money for the agent) | ✅ own                                | ✅ own                                     | ✅ assigned, no money       | ✅ assigned case                                              | ❌                                   |                                           |
| `GET /api/cases/{id}` (parties never see reviewer notes)                                                                             | ✅ party                              | ✅ party                                   | ❌                          | ✅ queue read                                                 | ✅ reconciliation cases              |                                           |
| `POST /api/orders/{id}/appeal`                                                                                                       | ✅ own, contested state               | ✅ own, contested state                    | ❌                          | ❌                                                            | ❌                                   |                                           |
| `POST /api/cases/{id}/assign`                                                                                                        | ❌                                    | ❌                                         | ❌                          | ✅ unassigned or own                                          | ✅ reconciliation, unassigned or own |                                           |
| `POST /api/reviews/{id}/decision`                                                                                                    | ❌                                    | ❌                                         | ❌                          | ✅ assigned case, reason required, step-up if money-affecting | ✅ reconciliation cases              |                                           |

**Never grantable, to any role:**

- **Agent:** marking "buyer accepted", entering wallet instructions or marking a payout (PRD §6.4)
- **Seller:** triggering release or overriding the buyer's doorstep decision. The seller dashboard has no release button (§6.3, §9.2)
- **Reviewer:** editing balances, impersonating users or bypassing guards (§6.5, §7.3)
- **AI service:** any write or money action (D-06)
- **Anyone:** supplying payout or refund amounts from the client

## Data visibility

- The **buyer's ceiling** is visible to the buyer and the server only. The **seller's floor** is visible to the seller
  and the server only. Neither ever goes to the counterparty, the agent or the other side's AI prompts. Reviewer access
  is **OPEN** (AUTH-5).
- Per D-07, all parties see the same frozen agreement, inspection checklist and funds _state_.
- The **agent** sees the assigned parcel, the delivery address during the active task and the checklist. The agent never
  sees wallet balances or payment details.
- **Evidence** is served through signed, short-lived URLs issued per request after an authorization check.

## Audit

Every mutation and every denied attempt records:

- timestamp, request ID and idempotency key
- actor ID, principal type and role
- action, resource ID, and the previous and next state
- decision and reason

Never log tokens, OTPs, private limits or raw evidence. The audit store is append-only.

## Tests

- **Cross-role matrix:** for each endpoint × role × relationship (own or other), assert either allowed, or a 403 with no
  mutation and an audit entry (FR-01).
- **Doorstep:** AT-08, AT-09 and AT-14, plus nonce replay, expired session, agreement-hash mismatch and stale step-up.
- **Webhooks:** bad signature, stale timestamp, replay and unknown order reference (AT-15).
- **Services:** `services/ai` rejects any call without a valid OIDC token from the `apps/web` service account.

## Open decisions

| ID     | Decision                                  | Suggested prototype default                                                       |
| ------ | ----------------------------------------- | --------------------------------------------------------------------------------- |
| AUTH-1 | Buyer and seller sign-in method           | Phone OTP through Identity Platform, with email as fallback                       |
| AUTH-2 | Source of agent identities                | ALIGN-issued sandbox agent accounts; courier-partner integration before the pilot |
| AUTH-3 | Session lifetimes                         | Buyer/seller 7 days, agent one shift (≤ 12h), workforce ≤ 8h                      |
| AUTH-4 | Step-up window                            | 300 s                                                                             |
| AUTH-5 | Reviewer access to private limits         | Denied unless the case requires it; every access audited                          |
| AUTH-6 | Device-bound key for offline agent events | WebAuthn or platform key on the agent device                                      |
