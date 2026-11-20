<!--
  GENERATED from docs/ALIGN_Prototype_PRD_v2.1.docx (source of truth) by scripts/prd-to-md.mjs.
  Wireframes extracted to docs/wireframes/. Do not hand-edit requirement text here;
  update the .docx and run `bun run docs:prd` (or `npm run docs:prd`).
  Requirement IDs (D-, G-, A1-A8, FR-, AT-, W/M screens) are stable references for code, tests and PRs.
-->

# ALIGN

Understand the promise. Inspect before acceptance. Release only with trust.

**PRODUCT REQUIREMENTS + AI-FIRST UX BLUEPRINT**

Version 2.1 / VDPLABS / Startup Buildathon India 2026 / 20 November 2026

![3D illustrated AI-first discover wireframe](wireframes/W01-discover.png)

**TRUSTED RESALE & AI-FIRST COMMERCE / NAVY #1C2D63 / AI VIOLET #5B3FE0 / VERIFIED #17896B / AMBER #F2A33A**

18 desktop wireframes | 4 mobile layouts | AI-first doorstep acceptance and returns

**Version:** 2.1 (maintained version label; full requirements revision)  
**Date:** 20 November 2026  
**Owner:** VDPLABS | **Stage:** India Buildathon prototype | **Product:** ALIGN - AI, Ledger, Intelligent, Guaranteed, Negotiation  
**Design direction:** Trusted Resale & AI-first Commerce | Navy `#1C2D63` | AI violet `#5B3FE0` | Background `#F6F7FB`

**Product promise.** An AI-native, evidence-led marketplace that helps strangers agree on exactly what they are buying, protects the buyer's funded purchase through a regulated payment partner, and requires an informed buyer decision in the delivery agent's presence: **accept and release**, or **return immediately with the agent and follow the refund process**.

**Prototype honesty and payments gate.** Figures, device descriptions and AI text in these wireframes are illustrative examples, not real model judgments or financial balances. A buyer wallet may be shown as an experience, but production storage of value, order-level holds, settlement, refunds and seller payouts require appropriate authorised providers, contracts and legal validation in India. ALIGN does not itself hold customer funds, does not promise licensed escrow, and must not present a payment as executed until the partner confirms it. PayPal does not support India-to-India payments; it cannot serve the domestic example as proposed in the deck.

## 1. Document control, baseline and decision record

This remains **v2.1** throughout: requirements, wireframes, testing and handoff. The accessible prior working source is the complete `ALIGN_Prototype_PRD_v2.0` package, plus the original nine-page ALIGN Buildathon pitch. No separate v2.1 source artifact was provided, so this is a v2.1-labeled revision of that available baseline rather than an overwrite of an unseen file.

### 1.1 Decisions applied across the PRD

| Decision ID | Binding product decision | Affected surfaces |
| --- | --- | --- |
| D-01 | AI is a contextual, evidence-grounded guide at each user decision, not merely a back-office judgment service. | Discovery, product, listing, offer, terms, delivery, returns and reviewer UX |
| D-02 | Buyer funds wallet only when ready; licensed payment/PPI partner owns monetary value and provides ledger/authorization evidence. | Wallet, checkout, support, ledger, legal |
| D-03 | On order placement, the selected amount is atomically reserved and excluded from the available wallet balance. | Order, money ledger, event log |
| D-04 | No seller release before verified buyer acceptance during delivery-agent-present inspection. Courier delivery status is insufficient. | Delivery, payout guard, notifications |
| D-05 | Buyer can reject during eligible doorstep inspection, including subjective dissatisfaction, and physically hand the item back to the same agent. | Eligibility disclosures, buyer app, agent app, return/refund |
| D-06 | An AI recommendation may explain a mismatch but cannot accept an item, submit a return, authorize a refund, move money or override a human. | All model roles, backend auth, audit |
| D-07 | All parties see the same frozen agreement, inspection checklist and current funds state, with role-appropriate private limits. | Negotiation, agreement, inspection |
| D-08 | No automatic acceptance, seller payout, or forfeiture on timeout, agent departure, network error or inconclusive AI output. | Exceptional states, dispute handling |

### 1.2 Evidence and status language

**[DECK]** denotes constraints grounded in the original deck (3-8 images; four negotiation rounds; frozen evidence; state machine; server-owned payments; six existing AI roles; confidence under 0.60 escalates). **[PROPOSED v2.1]** denotes updated product policy or implementation design. **[GATE]** marks dependencies that prevent live financial launch. Reference website patterns inform UX, but do not establish rights, legal eligibility, infrastructure or integrations for ALIGN.

## 2. Product concept, problem and goal

### 2.1 Problem statement

Peer-to-peer cross-city trading fails because a seller will not ship before confidence in payment, and a buyer will not transfer money without confidence in item condition. A parcel's presence is not the same as the promised item. The pitch uses a Rs 45,000 phone as an illustrative case. Conventional checkout and 'delivered' notifications leave the buyer exposed to item substitution, missing accessories, cosmetic damage and untested specifications.

### 2.2 Product thesis - intelligence before, during and after a trade

ALIGN turns a vague listing into a **machine-readable, human-approved product promise**, helps the buyer find and negotiate against that promise, prepares a **doorstep verification checklist**, and explains the exact action needed at each handoff. Its decisive differentiator is **inspection before acceptance and payment release**. AI offers conclusions with referenced evidence and uncertainty; payment and legal decisions remain deterministic and human-authorized.

### 2.3 Goals and measurable quality bars

| Goal | Product outcome | Prototype pass criterion |
| --- | --- | --- |
| G-01 AI-first comprehension | Buyers see what fits, what is unknown and why. | Every key decision screen exposes context, evidence and a correction/skip path. |
| G-02 Shared promise | Buyer, seller and agent evaluate one agreed item definition. | Hash/version equality across agreement, packing and doorstep checklist. |
| G-03 User control | Buyer chooses accept or immediate agent return before completion. | Neither 'delivered' nor confidence score can auto-accept. |
| G-04 Financial separation | Seller is not paid while item is unaccepted. | Negative tests block payout in all pre-accept and return states. |
| G-05 Explainable AI | AI is advisory and challenges are visible. | 100% structured outputs; evidence refs; human review under 0.60. |
| G-06 Product usability | First-time buyers understand available/locked/refund statuses. | Moderated target >=80% accurately explain money status and complete guided walkthrough. |
| G-07 Demo integrity | Demo state is honest and inspectable. | Sandbox labeled; no invented live payment, carrier validation or model-success results. |

### 2.4 Personas

- **Buyer:** Wants a condition-matched, reasonably priced item; funds wallet shortly before purchasing; needs actionable AI advice and a quick doorstep accept/return decision.
- **Seller:** Wants clear, finite negotiation; confirmed order lock before dispatch; proof of condition; predictable payment on accepted delivery.
- **Delivery agent:** Has a short doorstep window; needs assigned-item verification, inspection start, handback capture and immutable receipts; cannot confirm acceptance for the buyer.
- **Human reviewer / support operator:** Resolves absent agent, disputed handback, late/non-received items, contradictory evidence, offline sync, payment provider errors and possible fraud under strict permissions.
- **Compliance/payment operations:** Reviews partner eligibility, refunds, reconciliation, KYC, chargebacks, incident handling and retention.

## 3. Non-negotiable experience rules

1. **AI is visible at decisions.** Panels say what AI noticed, why, and what remains unverified. User can correct prompts/results; no fabricated trust scores.
2. **Human labels are explicit.** `Seller-declared`, `AI-inferred`, `Agent-captured`, `Server-verified`, and `Partner-confirmed` are distinct provenance labels.
3. **One unique item, one locked agreement and one wallet allocation.** No multi-seller cart or pooled/unattributed payments in the prototype.
4. **Two separate codes.** Agent check-in/presence may use a code but MUST NOT count as buyer acceptance. Acceptance is a separate authenticated, explicit buyer action.
5. **Money is never released by a tracking event, elapsed time, AI confidence, courier declaration, or seller request.** No silent consent or misleading 'escrow guaranteed' claims.
6. **Return is a first-class outcome.** Before acceptance, an eligible buyer may reject as 'not satisfied' or report mismatch; the agent must receive the item back in a documented handback flow.
7. **Protect both parties.** Require agent identity, parcel linkage, seller dispatch proof and return custody proof. Do not use coerced acceptance; ambiguous custody enters review.
8. **Not everything is photograph-verifiable.** Battery, internal parts, hidden damage, warranty, authenticity, health or full functionality require a defined proof/test or must be marked unverified.

## 4. Scope and rollout boundaries

### 4.1 P0 prototype

- Authenticated buyer, seller, courier-agent and reviewer views with policy-aware access.
- AI intent extraction and evidence-based listing recommendations; seller 3-8 image onboarding, editable AI listing description and scam signals.
- Buyer's must-haves, private maximum; seller's private minimum; at most four negotiation rounds and server-checked offer arithmetic.
- Frozen agreement with items, price, accessories, inspection checklist, evidence versions, acceptable return conditions and buyer/seller acceptance.
- Buyer wallet top-up with provider-confirmed availability; available/locked/refund ledger views; idempotent order reservation.
- Real payment-partner integration only where eligibility, fund control, delayed release and refund mechanics are contractually and technically approved; otherwise an explicitly marked **sandbox simulation**.
- Receipt extraction, shipment proof, courier assignment and presence verification; deadline-aware order timeline.
- Delivery-agent-present buyer inspection, AI evidence comparison, explicit acceptance OR immediate rejection and agent handback.
- Provider-confirmed seller payout after acceptance OR provider-confirmed refund processing on return, with audit and exception queues.
- Mobile responsive journey, accessibility, model evaluation, tamper-aware evidence and reconciliation tests.

### 4.2 Not yet in scope

- Unlicensed ALIGN-operated stored-value wallet or pseudo-escrow; automatic settlement or AI payout decisions.
- Unconditional open-box returns with unsupported carriers or excluded product categories; carrier participation is a **launch gate**.
- Instant refund guarantees absent partner SLAs; refunds can require verified custody and provider settlement.
- Complex partial acceptance, split payouts, multiple products per order, offline spending, cross-border buyers and autonomous fraud bans.
- Buyer/seller reviews, insurance, warranty guarantees or item certification unless evidence and actual services exist.

### 4.3 Legal and commercial prerequisites [GATE]

RBI rules for prepaid payment instruments and payment aggregators govern relevant wallet/settlement activities in India. A marketplace funding a wallet for third-party purchases cannot assume a simple closed-loop exception. Confirm the exact bank/PPI issuer, PA, funds custody, provider APIs, KYC, caps, settlement timing, refund destination, partner liability and cancellation policy with qualified counsel. PayPal's domestic India limitation excludes it for the example. Courier agreements must explicitly permit inspection at doorstep, adequate inspection time, refusal, immediate handback, verifiable scan/receipt, and liability allocation. The document specifies **desired product behavior**; it does not certify regulatory or provider eligibility.

## 5. AI capability map and agent contracts

### 5.1 AI capability-to-screen matrix

| AI capability | Trigger and surface | User-visible value | Guard / fallback |
| --- | --- | --- | --- |
| A1 Buyer intent + fit [NEW] | Discover, results, listing | Structured constraints, why matched, unmet must-haves and proof gaps | Editable intent; no evidence => 'unknown', no invented match. |
| A2 Seller listing vision [DECK] | 3-8 photo upload | Draft cosmetic description, photo coverage and accessory candidates | Seller edits/approves; do not infer hidden functionality. |
| A3 Scam risk [DECK] | Listing/offer/handback anomalies | Suspicious signals with plain-language notices for review | No autonomous ban/payment block solely on model label. |
| A4 Guarded negotiation [DECK] | Offer and counteroffer | Explains open terms, drafts negotiation and limited counteroffers | Four rounds; private numbers server-only; user signs each offer. |
| A5 Receipt/document extraction [DECK] | Dispatch, handback | Parses tracking, seller origin, recipient route, parcel ID and timestamps | Cross-check against courier/provider; extraction is not verification. |
| A6 Arrival evidence compare [DECK] | Agent-present inspection | Promise-vs-item comparison, missing requirements, follow-up check suggestions | Confidence <0.60 or poor proof => human/unverified; no acceptance. |
| A7 Return case triage [NEW] | Doorstep rejection, offline case | Summarizes reason, linked photos, handback evidence and conflicting states | Buyer 'not satisfied' does not need AI approval; reviewer resolves. |
| A8 Settlement explanation [DECK adapted] | Acceptance, return/refund, review | Explains why seller payout blocked, permitted next action and provider status | No model-generated money instruction; server/partner authoritative. |

**Implementation note.** The deck specifies six independent AI roles (vision listing, vision compare, settlement, negotiation, scam risk, receipt). A1 and A7 are added v2.1 roles; A8 repurposes the deck's settlement role to **explain** deterministic outcomes, not propose partial captures. Each role uses versioned prompt/schema/configured model IDs; a missing required model fails readiness. Providers/models named in the deck are architectural suggestions, not evidence of current availability. The AI service remains stateless and has neither database write rights nor wallet/payment keys.

### 5.2 Required AI output envelope

```json
{
  "role": "arrival_compare",
  "agreement_version": "immutable-version-ref",
  "findings": [
    {"requirement_id": "req-2", "result": "unverified", "evidence_refs": [], "reason": "charger not visible"}
  ],
  "summary": "Check package contents with the agent before deciding.",
  "confidence": 0.58,
  "prompt_version": "reviewed-config-ref"
}
```

All references are opaque IDs; never accept raw arbitrary paths. Schema validation -> role authorization -> confidence gate (`<0.60` -> human-needed) -> independent business guards -> server-recorded output. One repair attempt is allowed for malformed model JSON; do not silently relax schemas. Strip unknown fields, block prompt injection in image/text/receipts, log model ID/version and references; suppress secret, private floor, ceiling, identity data and unrelated user information.

### 5.3 AI interaction grammar

**Observe -> explain -> let user verify -> ask for action.** E.g., 'AI noticed a possible scratch (photo 3); seller calls it a reflection. Check at the doorstep.' Every AI card provides an **Evidence** link, a **What I cannot verify** statement and a **Correct / Report** control. Confidence is calibrated and for reviewer gating; consumer UX uses 'appears to match', 'unknown' and 'review needed' instead of opaque overprecise percentages. No conversational assistant may impersonate the courier or obtain financial OTPs.

## 6. End-to-end journeys and user stories

### 6.1 Buyer - intended happy path

1. **Discover:** Buyer enters needs in natural language, inspects AI fit reasons and evidence gaps; opens listing.
2. **Offer:** Buyer selects must-haves, design/color/condition, included items, delivery address and private ceiling. Seller's hidden floor never appears to buyer; AI suggests but does not commit offers.
3. **Freeze:** Both approve item identity, price, evidence, parcel/inspection plan and explicit eligibility for immediate doorstep rejection. Frozen version is the only comparison basis.
4. **Fund when ready:** Buyer opens wallet and adds only intended amount via eligible licensed provider. Until verified callback, the amount is `TOPUP_PENDING`, not spendable.
5. **Place order:** Server atomically reserves order total from `AVAILABLE`; state becomes `FUNDS_LOCKED`. Seller sees 'Funds reserved; not payable until buyer acceptance'.
6. **Ship:** Seller submits courier/parcel evidence and tracking. Courier role verifies agent assignment at doorstep; no pre-accept payout.
7. **Inspect with agent:** Agent verifies parcel and starts inspection; buyer opens sealed package, performs defined checklist with agent, optionally uploads photos; AI compares evidence but does not decide.
8. **Accept:** Buyer explicitly checks attestation and selects 'Accept item and authorize release' before agent ends session. Server verifies unique buyer action, agent presence, agreement and no return dispute. Payout is requested once and only shown as paid after partner confirmation.
9. **Receipt:** Buyer and seller see status, item acceptance evidence and provider receipt without unnecessary private evidence exposure.

### 6.2 Buyer - doorstep refusal and immediate return

1. At the doorstep, buyer inspects before accepting. If **not satisfied** or item differs from design/condition/agreed inclusions, choose `Return with agent` (provided this order/carrier is eligible and disclosed in advance).
2. Buyer selects a reason (including 'Not satisfied'); uploads optional contextual proof. AI may identify discrepancies but is not a gate to refusal.
3. Agent accepts the same parcel back, records package/item ID, photos where appropriate, scan, custody timestamp and acknowledgment; buyer receives a handback receipt.
4. Server transitions to `RETURN_IN_AGENT_CUSTODY` only on verified agent custody event; reserves remain protected, seller payout remains blocked.
5. Return proceeds through courier tracking. Refund is initiated under the agreed policy when custody/provider conditions are met; status changes to `REFUNDED` **only** on verified provider result and ledger reconciliation. Show destination, deducted fees (if any and pre-disclosed), and expected timing only when partner SLA is known.
6. If the agent will not take the item, is missing, or the handback scan fails, mark `RETURN_EXCEPTION` and **do not release funds**. Provide an urgent support/reviewer path and safe custody instructions consistent with logistics policy.

### 6.3 Seller journey

Upload photos -> correct AI listing -> publish -> negotiate (at most four rounds) -> approve same terms -> see `FUNDS_LOCKED` evidence -> ship -> monitor `IN_TRANSIT` -> either buyer accepted and payout provider-confirmed OR return/handback and refund started. Seller may contest suspected item swap or courier irregularity, but cannot force payout or override buyer doorstep decision.

### 6.4 Delivery agent journey

Authenticate carrier-assigned identity -> scan order/parcel and check-in buyer presence -> open inspection session with visible terms -> remain present while buyer checks -> record buyer-signed **accept** or buyer-initiated **reject** -> on reject, take parcel and issue handback receipt -> sync signed custody event even if connection drops. Agent cannot tap 'buyer accepted', cannot input wallet instructions, and cannot mark payout.

### 6.5 Reviewer and money operations journey

Review queue sorted by urgency (agent left, wallet reserve mismatches, contradictory acceptance/return, failed provider callback, missing parcel) -> compare hashed event/evidence chain -> request independent proof -> choose documented resolution with reason -> server applies idempotent state guard -> separate payment operations reconcile provider outcome. Reviewer does not directly edit balance columns.

## 7. Wallet, order, delivery and return state machines

### 7.1 Wallet and funding state definitions

| Wallet label | Meaning shown to buyer | Eligible transitions |
| --- | --- | --- |
| `TOPUP_PENDING` | Funding initiated, awaiting licensed provider confirmation. | `AVAILABLE` or `TOPUP_FAILED` |
| `AVAILABLE` | Provider-confirmed balance available to spend. | `RESERVED` per order, subject to provider API |
| `RESERVED` / `FUNDS_LOCKED` | Exact order total cannot be spent again; partner controls hold. | To seller settlement after acceptance, or refund processing after return/cancel |
| `PAYOUT_PENDING` | Buyer accepted; seller payout requested, not yet confirmed. | `SELLER_PAID` or `PAYOUT_EXCEPTION` |
| `REFUND_PENDING` | Return/cancellation approved, provider processing. | `REFUNDED` or `REFUND_EXCEPTION` |
| `REFUNDED` | Provider-confirmed return of value to allowed destination. | Terminal for amount refunded |
| `TOPUP_FAILED` / `RECONCILIATION_REQUIRED` | Do not count amount as spendable. | Retry or operator reconciliation |

**Balance invariant.** In minor units, `available >= 0`, `reserved >= 0`, `seller_paid <= prior_order_locked`, `refund_confirmed <= prior_order_locked`, and `seller_paid + refund_confirmed <= prior_order_locked` for each order (net of policy-specific, explicitly disclosed fees handled separately). No money is created by a webhook replay. Server ledger is an **auditable mirror**, reconciled to the licensed provider's authoritative records; it is not proof that ALIGN has legal custody.

### 7.2 Order and inspection states

`LISTED -> NEGOTIATING -> AGREEMENT_PENDING -> AGREED -> WALLET_FUNDING (optional) -> FUNDS_LOCKED -> DISPATCH_PENDING -> IN_TRANSIT -> AGENT_ARRIVED -> INSPECTION_IN_PROGRESS`

At inspection, two mutually exclusive branches:

- **Acceptance:** `BUYER_ACCEPTED -> PAYOUT_PENDING -> SELLER_PAID -> CLOSED_ACCEPTED`.
- **Immediate return:** `BUYER_REJECTED -> RETURN_HANDOFF_PENDING -> RETURN_IN_AGENT_CUSTODY -> RETURN_IN_TRANSIT -> REFUND_PENDING -> REFUNDED -> CLOSED_RETURNED`.

Exceptions: `TOPUP_FAILED`, `RESERVE_FAILED`, `COURIER_UNAVAILABLE`, `MISROUTED`, `DELIVERY_FAILED`, `AGENT_NO_SHOW`, `INSPECTION_INTERRUPTED`, `ACCEPTANCE_EVIDENCE_INVALID`, `RETURN_EXCEPTION`, `LOST_IN_RETURN`, `PAYOUT_EXCEPTION`, `REFUND_EXCEPTION`, `HUMAN_REVIEW_REQUIRED`, `RECONCILIATION_REQUIRED`, `CANCELLED_BEFORE_DISPATCH`.

**Crucial distinction:** `AGENT_ARRIVED`, `COURIER_DELIVERED`, `INSPECTION_STARTED`, and `AI_MATCHED` are **not** payout-releasing events. `BUYER_ACCEPTED` requires authenticated buyer intent, accepted agreement version, agent presence proof, and no conflicting return decision. Even then the UI first shows `PAYOUT_PENDING` and only later `SELLER_PAID` after provider evidence.

### 7.3 Transition guard matrix

| Transition/action | Initiator | Preconditions | Prohibited shortcut |
| --- | --- | --- | --- |
| Fund wallet | Buyer + partner | KYC/eligibility, quoted amount, provider authentication | Client balance increment on click |
| Lock order amount | Buyer through server | Both agree, item available, sufficient confirmed wallet funds, provider reserve succeeds | Double reservation / unconfirmed top-up |
| Dispatch | Seller + verified courier | Order locked, shipping window open, address/parcel evidence | Seller shipping solely on pending payment |
| Start inspection | Verified agent | Assigned parcel, agent identity, presence/check-in, eligible service | Courier tracking says delivered |
| Accept item | Buyer | Inspection active, same frozen agreement, agent present, valid nonce, buyer attestation | Agent accepts, AI accepts, OTP equals consent |
| Release seller payout | Server to partner | Verified buyer acceptance, no return, no dispute, idempotent release request | Release on arrival, time elapsed or AI match |
| Reject + handback | Buyer + agent | Inspection active; rejection before acceptance; courier service supports handback | Force accept then request conventional return |
| Refund funds | Server/partner | Return/cancel entitlement and proof milestone, unique provider refund | Refund and seller payout both complete |
| Human exception resolution | Reviewer through server | Policy + RBAC + evidence + reason | Manual ledger edit or bypass guard |

### 7.4 Funds lifecycle examples

**Accepted:** Wallet Available Rs 45,000 -> reserve Rs 43,500 -> Available Rs 1,500 / Locked Rs 43,500 -> buyer accepts in agent presence -> request release -> partner confirms -> seller paid Rs 43,500 (subject to disclosed fees) / Locked Rs 0.

**Rejected:** Wallet Available Rs 45,000 -> reserve Rs 43,500 -> buyer rejects -> agent handback confirmed -> payout remains Rs 0 -> refund pending Rs 43,500 -> provider confirms refund to permitted destination -> refund completed. All amounts are illustrative and ignore separately disclosed fees; actual balances require provider events.

## 8. Functional requirements with auditable acceptance

| ID | Priority | Requirement | Verification |
| --- | --- | --- | --- |
| FR-01 | P0 | Authenticate buyer, seller, delivery agent and reviewer; enforce every transition server-side. | Cross-role 403; no mutation; audit recorded. |
| FR-02 | P0 | Seller uploads 3-8 images, edits AI draft, identifies condition/accessories; immutable version on publish. | 2/9 rejected; edit preserved; EXIF GPS scrubbed. |
| FR-03 | P0 | AI parses buyer intent and returns grounded match matrix with unknowns. | No proof => 'unverified'; buyer corrects extracted requirement. |
| FR-04 | P0 | Guarded four-round negotiation with buyer ceiling and seller floor never leaked. | Round 5 blocked; opponent payload/log/prompt excludes secret. |
| FR-05 | P0 | Freeze mutually accepted terms and exact doorstep inspection checklist. | All roles reference same hash; change invalidates approval. |
| FR-06 | P0 | Buyer can fund wallet when ready through eligible licensed provider. | Pending top-up not spendable; duplicate callback idempotent. |
| FR-07 | P0 | Reserve total atomically on placed order; separate available and locked balances. | Double order/reserve fails; insufficient funds blocked. |
| FR-08 | P0 | No seller payout until verified inspection-time buyer acceptance. | Delivery scan, timer, AI result, seller request cannot release. |
| FR-09 | P0 | Seller/courier submit parcel, courier, route, dispatch and assignment evidence. | Wrong route/parcel/expired lock blocks dispatch confirmation. |
| FR-10 | P0 | Agent-only check-in and explicit live inspection session. | Absent/unauthorized agent cannot start inspection. |
| FR-11 | P0 | AI compares frozen promise with doorstep evidence; unresolved attributes identified. | Evidence refs and uncertainty shown; <0.60 -> human path. |
| FR-12 | P0 | Buyer performs explicit accept with presence attestation and separate action. | Agent OTP alone cannot accept; immutable consent stored. |
| FR-13 | P0 | Seller payout via partner only after acceptance; separate pending and confirmed states. | Idempotent release; failed webhook does not mark paid. |
| FR-14 | P0 | Buyer can reject before accepting as mismatch or dissatisfaction, if order eligible. | Rejection accessible regardless of AI score; no coerced accept. |
| FR-15 | P0 | Immediate handback with agent scan, proof, custody event and receipt. | Unverified handback opens exception; payout remains blocked. |
| FR-16 | P0 | Refund status transparent and provider-confirmed; destination/fees/sla disclosed. | No 'refunded' before verified response; no double settlement. |
| FR-17 | P0 | Offline sync, interrupted inspection and agent departure fail closed. | No acceptance/payout on timeout or offline ambiguous state. |
| FR-18 | P0 | Structured AI role outputs with traceable evidence and prompt/model version. | Schema/guard tests; role threshold; injection red-teaming. |
| FR-19 | P0 | Notifications, order timeline and wallets state sourced from verified events. | Stale status flagged; exact next action role-appropriate. |
| FR-20 | P0 | Buyer and seller see human review/appeal path on contested state. | Case reason, timestamps, ownership and audit; no payout bypass. |
| FR-21 | P0 | No live domestic checkout without payment/courier provider gates. | Production feature flags fail closed; demo clearly labeled. |
| FR-22 | P0 | Responsive/accessible AI-first UI and correct readable colors. | Keyboard/touch/contrast checks; zero misleading AI/payment labels. |

## 9. Interaction architecture and navigation

### 9.1 Context-led interface model (not generic storefront)

The main navigation is **Explore with AI / My trades / Wallet / List with AI / Help**. The listing detail is an **Evidence report**, not just a photo grid. Offer is a **Requirements builder**; negotiation is a **Guarded agreement room**; checkout is a **Funds-lock explanation**; delivery is a **live doorstep checklist**; returns are **agent handback flows**. Every stage includes a contextual **ALIGN Intelligence** panel with facts, uncertainties, proof links and a correction control. The agent has a restricted operational check-in experience rather than seller/buyer navigation.

### 9.2 Navigation and release conditions

`AI discover -> Proof-backed product -> Buyer requirements -> Guarded negotiation -> Frozen inspection contract -> Wallet top-up (when ready) -> Order lock -> Shipment/agent assignment -> Live doorstep check -> ACCEPT & payout OR REJECT & immediate handback -> Provider-confirmed seller payout / refund -> closed receipt.`

No clickable CTA in the frontend may bypass a prerequisite. A disabled action explains why it is disabled and the correction needed. Seller dashboard never displays a release button; buyer Wallet distinguishes 'available', 'reserved', 'pending refund' and 'settled'; delivery-agent app has only assigned tasks and receipt/proof controls. Lower-risk browsing works without sign-in; money actions require authentication and eligibility.

### 9.3 Prototype interaction states

| State | Buyer message and action | Seller / agent message | AI behavior |
| --- | --- | --- | --- |
| `TOPUP_PENDING` | 'Funds are being confirmed'; retry only safely | Seller cannot dispatch | Explain delay; no claim of available funds |
| `FUNDS_LOCKED` | 'Reserved for this order; not yet paid to seller' | Seller may dispatch only if verified | Explain money path and inspection plan |
| `IN_TRANSIT` | Track courier and review inspection checklist | Seller sees payout blocked | Proactive checklist, no acceptance inference |
| `AGENT_ARRIVED` | 'Inspect while agent is here' | Agent verifies parcel/presence | Compare evidence if enabled |
| `BUYER_ACCEPTED` | 'Release requested; confirming with provider' | Agent closes handoff; seller sees payout pending | Explain why release now allowed |
| `BUYER_REJECTED` | 'Hand parcel back to agent' | Agent scans and issues receipt | Summarize mismatch; do not force reason |
| `RETURN_IN_AGENT_CUSTODY` | 'Item handed back; refund awaiting next step' | Agent/courier responsible for custody trail | Show verified next event only |
| `REFUNDED` | 'Refund confirmed by provider' | Seller payout blocked/returned | Explain receipts and destination |
| `HUMAN_REVIEW_REQUIRED` | Clear next action and contact | No autonomous disposition | AI bundles evidence; no final decision |

## 10. Screen-by-screen AI-first wireframes and contracts

Each wireframe is an **original concept** with illustrative content only, a distinct primary actor and a contextual AI decision card. The corresponding browser file supports switching between 22 wireframe screens; it is not a live functional prototype. Screen contracts make UI behavior implementable.

### W01 - AI-guided discovery [PROPOSED v2.1]

**Primary actor:** Buyer. **Decision:** Help me find an item that meets my requirements. **Primary CTA:** Compare evidence. **Secondary action:** Try: Find a used phone under Rs 45,000.

**Purpose-built layout:** Search by requirements, not only keywords. Natural-language requirements, extracted filters, evidence-linked recommendations, privacy explanation.

**AI at this exact moment:** I found listings with similar specifications. I cannot verify battery health from photos alone. Open each evidence report before making an offer. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** What matters to you? - A phone under Rs 45,000, reliable battery, no cracks; shipping to my city.. Matched listings - Three evidence-backed options • condition disclosure • inclusion list. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** No matches -> suggest editable relaxation; vague request -> clarifying prompts; failed model -> normal keyword search.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `ai_search_started; ai_intent_corrected; evidence_result_opened` (event names illustrative, never log private limits or raw evidence).

![3D illustrated AI-first discover wireframe](wireframes/W01-discover.png)

*WIREFRAME • DISCOVER / conceptual layout; illustrative data only*

### W02 - Intent-based matches [PROPOSED v2.1]

**Primary actor:** Buyer. **Decision:** Refine requirements. **Primary CTA:** Request missing proof. **Secondary action:** Edit needs.

**Purpose-built layout:** Show reasoned fit and uncertainty. Must-have token chips, verified/unverified coverage, proof-gap requests; avoid fake seller ratings.

**AI at this exact moment:** One option satisfies the photo-confirmed requirements. Ask the seller to provide battery-health evidence before committing. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Your non-negotiables - Budget <= Rs 45,000 • No screen cracks • Charger included. Evidence-ranked results - Illustrative phone A: matches 2/3 confirmed criteria; battery unverified. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** Unavailable listing; stale proof; requirement contradictions; re-ranking transparent.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `ai_match_seen; unmet_requirement_opened; ask_seller_proof` (event names illustrative, never log private limits or raw evidence).

![3D illustrated AI-first results wireframe](wireframes/W02-results.png)

*WIREFRAME • RESULTS / conceptual layout; illustrative data only*

### W03 - Evidence-first listing detail [PROPOSED v2.1]

**Primary actor:** Buyer. **Decision:** Inspect the agreed promise. **Primary CTA:** Build protected offer. **Secondary action:** Open evidence map.

**Purpose-built layout:** See AI finding, seller declaration and proof separately. Evidence photo carousel, seller vs AI provenance, functional claims list, open-box eligibility, visible return limitations.

**AI at this exact moment:** This listing appears compatible with your request, but the battery requirement lacks proof. Add it as a must-have before negotiating. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Item evidence gallery - Front / back / screen / corners / accessories / defects. AI-fit comparison - Screen: appears intact | Charger: seller-declared | Battery: unverified. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** Photo mismatch, missing accessories, excluded category, seller claim challenged.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `pdp_evidence_opened; ai_caveat_seen; offer_started` (event names illustrative, never log private limits or raw evidence).

![3D illustrated AI-first product wireframe](wireframes/W03-product.png)

*WIREFRAME • PRODUCT / conceptual layout; illustrative data only*

### W04 - Seller AI listing studio [PROPOSED v2.1]

**Primary actor:** Seller. **Decision:** Upload 3-8 item photos. **Primary CTA:** Review and publish. **Secondary action:** Accept / correct AI labels.

**Purpose-built layout:** Seller approves every AI-derived statement. 3-8 image upload, labeled defect list, manual correction, private floor, policy eligibility selector.

**AI at this exact moment:** I highlighted a possible scratch near the rear lens. Confirm whether it is a scratch, reflection, or image artifact. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Photo evidence - Add front, back, ports, screen-on, corners, included items. Review AI draft - Cosmetic: minor scuffs | Function: not tested | Accessories: charger. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** 2/9 photos; unsafe upload; OCR hallucination; missing required field; model timeout.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `seller_image_upload; ai_listing_corrected; publish_confirmed` (event names illustrative, never log private limits or raw evidence).

![3D illustrated AI-first seller wireframe](wireframes/W04-seller.png)

*WIREFRAME • SELLER / conceptual layout; illustrative data only*

### W05 - Buyer intent + offer composer [PROPOSED v2.1]

**Primary actor:** Buyer. **Decision:** Set private ceiling and must-haves. **Primary CTA:** Start negotiation. **Secondary action:** Preview testable terms.

**Purpose-built layout:** AI translates conditions into a testable agreement. Private ceiling, required condition/design, inspection methods, exact expected accessories, editable AI terms.

**AI at this exact moment:** Your request contains two verifiable conditions and one that may need diagnostics. Define the inspection method before agreeing. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Private price ceiling - Rs 45,000 • visible only to buyer + server guard. Must-have checklist - Original screen • charger included • no water damage. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** Hidden spec not testable; invalid amounts; budget below allowed server guard.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `buyer_requirement_saved; verification_method_changed` (event names illustrative, never log private limits or raw evidence).

![3D illustrated AI-first offer wireframe](wireframes/W05-offer.png)

*WIREFRAME • OFFER / conceptual layout; illustrative data only*

### W06 - Guarded AI negotiation [PROPOSED v2.1]

**Primary actor:** Buyer / Seller. **Decision:** Four rounds maximum. **Primary CTA:** Review frozen agreement. **Secondary action:** Draft counteroffer.

**Purpose-built layout:** AI drafts offers; server validates amounts and terms. Four-round transcript; visible accepted/pending conditions; accept/counter/decline controls; guard messages.

**AI at this exact moment:** I can suggest a counteroffer and summarize unresolved conditions. Your acceptance is always explicit. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Trade conversation - Round 2 of 4 • Proposed Rs 43,500 • Charger required. Terms under discussion - Agreed: condition grade • Pending: charger photo • Pending: shipping. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** Round 5; seller revises listing; prompt secret leakage; AI unavailable.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `negotiation_draft_requested; offer_countered; term_accepted` (event names illustrative, never log private limits or raw evidence).

![3D illustrated AI-first negotiation wireframe](wireframes/W06-negotiation.png)

*WIREFRAME • NEGOTIATION / conceptual layout; illustrative data only*

### W07 - AI agreement compiler [PROPOSED v2.1]

**Primary actor:** Both parties. **Decision:** Freeze the exact requirements. **Primary CTA:** Accept agreement version. **Secondary action:** Resolve uncertainty.

**Purpose-built layout:** Both accept one immutable evidence version. Side-by-side requirement and inspection method, item photos, both approvals, hash, courier/return policy.

**AI at this exact moment:** These four requirements are checkable at the doorstep. Battery-health claim still lacks a reliable test method: resolve before confirming. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Agreed item promise - Device identity • exact condition • accessories • exclusions • price. Doorstep inspection plan - Check screen + body + included charger while agent waits. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** Stale version; unsupported doorstep tests; one acceptance missing; transport unavailable.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `agreement_summary_seen; requirement_unverifiable; agreement_approved` (event names illustrative, never log private limits or raw evidence).

![3D illustrated AI-first agreement wireframe](wireframes/W07-agreement.png)

*WIREFRAME • AGREEMENT / conceptual layout; illustrative data only*

### W08 - Wallet funding, when ready [PROPOSED v2.1]

**Primary actor:** Buyer. **Decision:** Add funds through licensed partner. **Primary CTA:** Add funds (sandbox only). **Secondary action:** Review fee / refund policy.

**Purpose-built layout:** Separate spendable, reserved and pending balances. Partner name/status, available/locked/pending, KYC consent, top-up and payment method, fees.

**AI at this exact moment:** Fund only when ready. Money is not sent to the seller at top-up. Your future order will reserve an exact amount. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Wallet summary - Available Rs 0 / Locked Rs 0 / Pending Rs 0. Add funds - Enter amount -> provider payment -> confirmed available balance. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** Top-up pending, failed, reversed, over-limit or duplicated; wallet disabled by provider gate.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `wallet_topup_requested; provider_topup_confirmed; wallet_info_opened` (event names illustrative, never log private limits or raw evidence).

![3D illustrated AI-first wallet wireframe](wireframes/W08-wallet.png)

*WIREFRAME • WALLET / conceptual layout; illustrative data only*

### W09 - Order lock and checkout [PROPOSED v2.1]

**Primary actor:** Buyer. **Decision:** Reserve wallet funds for this order. **Primary CTA:** Place protected order. **Secondary action:** See hold terms.

**Purpose-built layout:** Seller receives no payout on order placement. Order total with exact fees; balance availability; reservation and seller-not-paid explanation; review confirmation.

**AI at this exact moment:** Your money will remain held by the eligible payment partner while the item is in transit. Arrival alone does not release it. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Order breakdown - Price Rs 43,500 • Disclosed fees • Total = confirmed total. Money journey - Wallet available -> ORDER LOCKED -> doorstep accept OR doorstep return. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** Insufficient balance, duplicate reservation, race for sold item, provider timed out.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `order_reserve_requested; funds_lock_confirmed; reserve_failed` (event names illustrative, never log private limits or raw evidence).

![3D illustrated AI-first lock wireframe](wireframes/W09-lock.png)

*WIREFRAME • LOCK / conceptual layout; illustrative data only*

### W10 - Seller dispatch workspace [PROPOSED v2.1]

**Primary actor:** Seller. **Decision:** Ship only after verified order lock. **Primary CTA:** Submit dispatch evidence. **Secondary action:** Fix receipt details.

**Purpose-built layout:** AI checks receipt fields and packaging evidence. Carrier identity/route, packaging photo, pickup proof, AI receipt extraction, no-release warning.

**AI at this exact moment:** Receipt destination appears different from the agreed city. Review before handing the parcel to the courier. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Dispatch evidence - Courier / Tracking ID / Destination / Sealed package photos. Release condition - Seller payout: BLOCKED • Buyer acceptance: NOT RECEIVED. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** Wrong destination, non-assigned carrier, parcel ID conflict, missed dispatch SLA.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `shipping_proof_uploaded; receipt_discrepancy_flagged` (event names illustrative, never log private limits or raw evidence).

![3D illustrated AI-first dispatch wireframe](wireframes/W10-dispatch.png)

*WIREFRAME • DISPATCH / conceptual layout; illustrative data only*

### W11 - Delivery agent check-in [PROPOSED v2.1]

**Primary actor:** Verified delivery agent. **Decision:** Confirm presence, not acceptance. **Primary CTA:** Start inspection. **Secondary action:** Verify parcel and presence.

**Purpose-built layout:** Agent handoff has its own role and audit proof. Assigned courier ID, parcel ID, check-in code distinct from acceptance, inspection timer and rules.

**AI at this exact moment:** I can show the agreed inspection checklist to both people. I cannot confirm the item for the buyer. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Agent identity + handoff - Assigned carrier ID • parcel ID • buyer check-in code. Inspection session - Unopened / Opened / Inspecting / Accepted / Rejected. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** Fake agent, late arrival, unsigned scan, multi-device, offline carrier.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `agent_checked_in; inspection_started; agent_offline_detected` (event names illustrative, never log private limits or raw evidence).

![3D illustrated AI-first agent wireframe](wireframes/W11-agent.png)

*WIREFRAME • AGENT / conceptual layout; illustrative data only*

### W12 - AI-assisted doorstep inspection [PROPOSED v2.1]

**Primary actor:** Buyer + delivery agent. **Decision:** Compare item with the frozen promise. **Primary CTA:** Accept or return. **Secondary action:** Retake photo / inspect item.

**Purpose-built layout:** Side-by-side evidence; buyer makes the decision. Frozen promise vs received evidence matrix, AI unknowns, retake photo and two visually equal decisions.

**AI at this exact moment:** Charger is not visible in the current photo. Ask the agent to help check the box contents before deciding. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** What was promised vs received - Screen uncracked ✓ Charger included ? Color matches ✓. Two explicit decisions - ACCEPT AND RELEASE / RETURN WITH AGENT. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** Agent absent, no photo permission, AI disagrees, elapsed session, connectivity gap.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `inspection_check_completed; ai_evidence_flagged; buyer_decision_selected` (event names illustrative, never log private limits or raw evidence).

![3D illustrated AI-first doorstep wireframe](wireframes/W12-doorstep.png)

*WIREFRAME • DOORSTEP / conceptual layout; illustrative data only*

### W13 - Acceptance and release authorization [PROPOSED v2.1]

**Primary actor:** Buyer + agent. **Decision:** Buyer explicitly confirms acceptance. **Primary CTA:** Confirm item acceptance. **Secondary action:** Back to inspection.

**Purpose-built layout:** Payout waits for verified acceptance event. Independent buyer attestation, agent proof, separate release confirmation and provider pending state.

**AI at this exact moment:** Your decision will authorize release, but the final payment status is confirmed only by the payment partner. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Buyer attestation - I inspected this item in the agent’s presence and accept it.. Payment release - PAYOUT_PENDING -> PAID only after provider webhook + ledger match. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** Accidental double press, return already initiated, agreement changed, invalid presence.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `acceptance_confirmed; release_requested; payout_confirmed` (event names illustrative, never log private limits or raw evidence).

![3D illustrated AI-first accept wireframe](wireframes/W13-accept.png)

*WIREFRAME • ACCEPT / conceptual layout; illustrative data only*

### W14 - Immediate return at the doorstep [PROPOSED v2.1]

**Primary actor:** Buyer + delivery agent. **Decision:** Reject before accepting delivery. **Primary CTA:** Hand back to agent. **Secondary action:** Capture return proof.

**Purpose-built layout:** Agent reclaims parcel before leaving. Not satisfied/mismatch reason choices, proof optional, agent scan and receipt; never force AI proof.

**AI at this exact moment:** I detected a possible mismatch. Add clear photographs if possible. You may choose “Not satisfied” without an AI finding. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Why return? - Mismatch / Damage / Missing item / Not satisfied. Proof of handback - Photos • Agent acknowledgment • Parcel scan • Return receipt. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** Agent refusal to take parcel, damage during open-box, buyer walks away, wrong parcel.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `return_selected; handback_initiated; handback_receipt_issued` (event names illustrative, never log private limits or raw evidence).

![3D illustrated AI-first return wireframe](wireframes/W14-return.png)

*WIREFRAME • RETURN / conceptual layout; illustrative data only*

### W15 - Return and refund tracker [PROPOSED v2.1]

**Primary actor:** Buyer / Seller. **Decision:** Track funds without ambiguous promises. **Primary CTA:** Contact support. **Secondary action:** View handback receipt.

**Purpose-built layout:** Refund timing tied to actual provider evidence. Return custody timeline, seller block, refund method and policy, verified provider receipt.

**AI at this exact moment:** The item has been handed to the agent. Seller payout is still blocked. Refund status updates when the partner confirms. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Return journey - Rejected -> Agent custody verified -> Return in transit -> Refund initiated. Wallet and payout ledger - Seller release Rs 0 • Pending refund Rs 43,500 • Refund ref pending. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** Lost in return, provider reversal pending, wallet credit delayed, split fees, duplicate refund.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `return_custody_confirmed; refund_requested; refund_confirmed` (event names illustrative, never log private limits or raw evidence).

![3D illustrated AI-first refund wireframe](wireframes/W15-refund.png)

*WIREFRAME • REFUND / conceptual layout; illustrative data only*

### W16 - AI-guided order timeline [PROPOSED v2.1]

**Primary actor:** Buyer / Seller. **Decision:** Know the next required action. **Primary CTA:** View order evidence. **Secondary action:** View doorstep checklist.

**Purpose-built layout:** Contextual AI explanation, not generic tracking. Proof-linked event timeline, actor-specific next step, agent assignment and money status.

**AI at this exact moment:** Your parcel is near delivery. Review the four agreed checks before the agent arrives. Keep the acceptance code private. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Order status - FUNDS_LOCKED -> IN_TRANSIT -> AGENT_ARRIVED -> INSPECTING. My next action - Buyer: inspect while agent present / Seller: view hold status. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** No ETA, stale courier update, contradictory delivered and unaccepted status.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `timeline_opened; ai_next_action_seen` (event names illustrative, never log private limits or raw evidence).

![3D illustrated AI-first orders wireframe](wireframes/W16-orders.png)

*WIREFRAME • ORDERS / conceptual layout; illustrative data only*

### W17 - Human exception and dispute console [PROPOSED v2.1]

**Primary actor:** Reviewer. **Decision:** Resolve unresolved cases safely. **Primary CTA:** Submit review decision. **Secondary action:** Request missing evidence.

**Purpose-built layout:** AI assists; reviewer records reason and independent checks. Conflicting proof panel, actor timeline, model refs, reviewer notes and enforced resolution path.

**AI at this exact moment:** The agent left without buyer confirmation. This is unresolved delivery, not acceptance. Seller payout must remain blocked. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Review queue - Agent left • Conflicting evidence • Lost parcel • Low confidence. Resolution controls - Request proof • Confirm return custody • Escalate provider reconciliation. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** Unauthorized reviewer, payment reconciliation failure, dispute reopened.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `case_opened; human_review_actioned; escalation_added` (event names illustrative, never log private limits or raw evidence).

![3D illustrated AI-first review wireframe](wireframes/W17-review.png)

*WIREFRAME • REVIEW / conceptual layout; illustrative data only*

### W18 - My trades, wallet and actions [PROPOSED v2.1]

**Primary actor:** Buyer / Seller. **Decision:** One useful home for all active trades. **Primary CTA:** Open wallet statement. **Secondary action:** View prioritized actions.

**Purpose-built layout:** AI explains exact next step and financial separation. Prioritized to-dos, trade status and wallet balances with AI guidance.

**AI at this exact moment:** One order needs your doorstep inspection and another is waiting on verified return custody. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Trade cards - Inspection due / Wallet needs funding / Return in transit. Money center - Available • Locked • Pending refund • Settled payout history. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** Empty wallet, no trades, multiple transactions, blocked return.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `dashboard_action_opened; wallet_statement_viewed` (event names illustrative, never log private limits or raw evidence).

![3D illustrated AI-first dashboard wireframe](wireframes/W18-dashboard.png)

*WIREFRAME • DASHBOARD / conceptual layout; illustrative data only*

### M01 - Mobile doorstep companion [PROPOSED v2.1]

**Primary actor:** Buyer. **Decision:** Inspect now with agent. **Primary CTA:** Accept / return. **Secondary action:** Retake proof.

**Purpose-built layout:** Two large action choices and compact checklist. Single column; agent present marker; checkboxes; persistent accept / return; no hidden confirmation.

**AI at this exact moment:** AI: Charger not verified. Please check before deciding. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Doorstep checklist - Condition • Design • Accessories • Damage. Decision bar - Accept & release / Return with agent. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** 320px width, screen reader, slow camera, one-handed interaction.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `mobile_inspection_started; mobile_decision_confirmed` (event names illustrative, never log private limits or raw evidence).

![Mobile mobile_doorstep interface wireframe](wireframes/M01-doorstep.png)

*WIREFRAME • MOBILE DOORSTEP / conceptual layout; illustrative data only*

### M02 - Mobile wallet + lock [PROPOSED v2.1]

**Primary actor:** Buyer. **Decision:** Add money when ready. **Primary CTA:** Fund wallet. **Secondary action:** View policy.

**Purpose-built layout:** Available vs reserved balances always visible. Large available vs locked labels; top-up KYC + partner notice; order reservation line.

**AI at this exact moment:** AI: You need Rs 43,500 plus disclosed fees to place this order. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Balance cards - Available / Locked / Pending refund. Top up and reserve - Fund -> provider confirmed -> checkout -> reserve. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** Payment app switch; provider callback late; small-screen fee disclosure.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `mobile_topup_started; mobile_reserve_seen` (event names illustrative, never log private limits or raw evidence).

![Mobile mobile_wallet interface wireframe](wireframes/M02-wallet.png)

*WIREFRAME • MOBILE WALLET / conceptual layout; illustrative data only*

### M03 - Mobile evidence report [PROPOSED v2.1]

**Primary actor:** Buyer. **Decision:** Ask evidence-based questions. **Primary CTA:** Make protected offer. **Secondary action:** Ask for proof.

**Purpose-built layout:** Show AI fit with proof and uncertainty. Short evidence-first hierarchy with expandable AI match and unknowns.

**AI at this exact moment:** AI: I cannot verify battery health from these photos. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Inspection before offer - Four agreed conditions • visual proof links. AI guidance - Ask seller for battery evidence. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** Missing photo alternative text, long device names, zoomed image.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `mobile_evidence_opened; mobile_offer_started` (event names illustrative, never log private limits or raw evidence).

![Mobile mobile_listing interface wireframe](wireframes/M03-listing.png)

*WIREFRAME • MOBILE LISTING / conceptual layout; illustrative data only*

### M04 - Mobile doorstep return [PROPOSED v2.1]

**Primary actor:** Buyer + agent. **Decision:** Hand parcel back without acceptance. **Primary CTA:** Confirm handback. **Secondary action:** Capture photo.

**Purpose-built layout:** One-screen return reason and custody receipt. Large reject button, agent handback scan, receipt, no automatic accept after interruption.

**AI at this exact moment:** AI: I can help organize your proof; your right to choose the return remains yours. The panel must expose source evidence, uncertainty and a way to challenge or correct the suggestion; the action remains human-controlled.

**Required content:** Return reason - Not satisfied / Wrong item / Damaged / Missing parts. Handback proof - Photo + agent scan + acknowledgment. Distinguish seller claims, model findings, verified logistics events and provider confirmations.

**Invalid / pending / exception states:** Agent leaves, timeout, no network, receipt not confirmed.

**Accessibility and assurance:** Persistent labels; assistive-technology status announcements; keyboard-reachable cards and actions; 44px minimum pointer targets; explicit text statuses not color-only. **Analytics:** `mobile_handback_started; handback_exception_opened` (event names illustrative, never log private limits or raw evidence).

![Mobile mobile_return interface wireframe](wireframes/M04-return.png)

*WIREFRAME • MOBILE RETURN / conceptual layout; illustrative data only*

## 11. Visual design and reusable UX system

### 11.1 Design principle

This is **evidence-first commerce**, not a generic e-commerce template recolored green. The top of the product page answers 'Does this meet my exact requirements?' rather than 'Buy now?'. Before money movement it answers 'What amount is available, what will be locked, who controls it, when can the seller be paid?'. At the doorstep it answers 'What did we agree, what is in front of me, can I accept or hand back now?'. The AI panel explains and links evidence; it is never the final authority.

### 11.2 Theme tokens and contrast

| Token | Value | Approved use |
| --- | --- | --- |
| `--brand-navy` | `#1C2D63` | Logo, primary controls, headings with adequate contrast |
| `--ai-violet` | `#5B3FE0` | AI notes and ✦ marks, always with an “AI” text label |
| `--verified` | `#17896B` | Verified, accepted and money-safe states, with text |
| `--accent-deal` | `#F2A33A` | Condition and offer cues, with dark text |
| `--page` | `#F6F7FB` | Calm page canvas |
| `--surface` | `#FFFFFF` | Form fields, evidence, cards |
| `--ink` | `#151B2E` | Body and button text on amber or tinted backgrounds |
| `--muted-ink` | `#5B6480` | Secondary label; validate contrast at final sizes |
| `--border` | `#DDE1EF` | Dividers and field outlines (not sole error signal) |
| `--error` | `#B42318` | Failed payment, handback problem, mismatch status with text |
| `--warning-bg` | `#FFF4E0` | Unverified / pending states, with dark text |

Navy on white supports readable high-contrast primary labels. Amber with white lettering is **not** suitable for normal text; use ink lettering on amber and tinted backgrounds. Violet marks AI, green marks verified, amber marks condition and offers, always with a text label. No green-only distinction between accepted and returned. Use accessible type sizes (body 16px web), clear error/help text, 8px spacing grid, evidence thumbnail ratios, focus outlines, motion reduction, responsive 320/390/768/1280 breakpoints and stable layout while AI is loading. Do not display artificial urgency, fabricated ratings, or claims of 'guaranteed refund' without an approved service.

### 11.3 Purpose-built component inventory

- **AI requirement chips:** `must-have`, `nice-to-have`, `needs evidence`, `unknown`; user may edit.
- **Promise-to-proof matrix:** each requirement has seller claim, frozen proof, buyer doorstep proof, AI finding and human decision.
- **Provenance ribbon:** Seller-declared / AI suggestion / Server verified / Partner confirmed.
- **Locked-funds strip:** Available / Locked for this order / Pending refund / Seller paid, each with definitions.
- **Inspection companion:** condition checklist; one-tap photo retake; agent-present indicator; **Accept & authorize release** and **Return with agent** equal-priority decisions.
- **Courier handback receipt:** scanned parcel, agent reference, custody time, buyer acknowledgment and return tracking.
- **AI answer card:** observed evidence / limits / suggested next action / report or correction control.
- **Reviewer evidence timeline:** immutable event comparisons, role/case notes and no direct payout override.

### 11.4 Mobile interaction priorities

Buyer may have one hand and only minutes with courier. Use sticky, high-contrast dual action controls when inspection is live; present the promised inspection plan before the agent arrives; camera and camera-denied alternatives; do not let in-app browsing or unrelated notifications obscure inspection. The first mobile screen must say 'Do not accept until inspection is complete'. The agent's check-in must not consume or display buyer payment credentials.

## 12. Data model, APIs and backend authority

### 12.1 Data entities

| Entity | Key fields (illustrative, exact schema TBD) | Owner/critical rule |
| --- | --- | --- |
| `User` / `RoleAssignment` | userId, roles, verification, consent | Identity Platform; role-scoped authorization |
| `Listing` / `PhotoEvidence` | listingId, 3-8 refs, seller declarations, version/hash, evidence metadata | Seller edits; immutable published version |
| `BuyerIntent` / `Offer` | editable requirements, private ceiling, offer rounds, acceptances | Server shields opposite party's limits |
| `AgreementSnapshot` | frozen item/price/condition/inspection methods, seller+buyer signatures, hash | Append-only versions |
| `WalletAccountMirror` | partnerWalletId, available, pending, reserved, KYC status, reconciledAt | Derived from partner events, never sole custody record |
| `FundingEvent` / `Reservation` | providerTxnId, amountMinor, idempotencyKey, state, orderId | Exactly-once application effect |
| `Order` / `PaymentAttempt` | status, lockedAmount, auth/settlement refs, timestamps | Single state machine writer |
| `Shipment` / `AgentAssignment` | courierRef, parcelId, route, tracking, agent identity, scan IDs | Signature/assignment verification |
| `InspectionSession` / `RequirementCheck` | agreement hash, agent proof, buyer actions, evidence refs, startedAt | No auto-accept; buyer owns decision |
| `Acceptance` / `Handback` | signed buyer event, agent ack, package scan, photos, nonce | Mutually exclusive for one inspection |
| `ReturnCase` / `Refund` | reason, custody timeline, refund destination, provider refs | Provider confirmation before completed state |
| `AIInference` / `ReviewCase` | role, model/prompt, confidence, evidence refs, human notes | No AI wallet write; audit-only inference |
| `LedgerEvent` / `WebhookInbox` | provider IDs, signed payload hashes, idempotency, double-entry mirror | Append-only; verified deduplicated |

### 12.2 Suggested API contracts (server-only money integration)

| API | Actor | Function and safety |
| --- | --- | --- |
| `POST /api/ai/intent` | Buyer | Parse and structure requirements; return evidence/ref limitations. |
| `POST /api/listings` / `/photos` | Seller | Upload media, AI analysis, manual approval and publish. |
| `POST /api/trades/{id}/offers` | Both | Submit offer against guarded server limits and four-round cap. |
| `POST /api/trades/{id}/agreement/accept` | Both | Sign immutable version; stale version -> conflict. |
| `POST /api/wallet/top-ups` | Buyer | Create provider top-up intent; never credit on frontend success alone. |
| `GET /api/wallet/statement` | Buyer | Provider-derived available/locked/refund history. |
| `POST /api/orders` | Buyer | Atomically reserve partner-backed funds after frozen agreement. |
| `POST /api/orders/{id}/dispatch` | Seller | Upload and verify courier receipt / destination. |
| `POST /api/orders/{id}/agent/check-in` | Agent | Verify assignment, parcel and presence; not acceptance. |
| `POST /api/orders/{id}/inspection/start` | Agent | Open verified inspection session / timestamps. |
| `POST /api/orders/{id}/inspection/evidence` | Buyer/agent | Store signed references; trigger nonbinding AI comparison. |
| `POST /api/orders/{id}/accept` | Buyer | Separate explicit signed acceptance; check agent presence, no handback. |
| `POST /api/orders/{id}/return/handback` | Buyer + agent | Reject, capture courier custody, issue receipt and block payout. |
| `POST /api/orders/{id}/payout/request` | Server internal only | Eligible only with signed acceptance and verified order state. |
| `POST /api/orders/{id}/refund/request` | Server internal only | Entitled return/cancel after documented policy milestone. |
| `POST /api/providers/webhook` | Provider | Verify signature, timestamp, idempotency and expected state. |
| `POST /api/reviews/{id}/decision` | Reviewer | Document permitted resolution; no manual balance overrides. |

All money API calls use idempotency keys and correlate to provider records. No browser directly calls the settlement partner with privileged keys. Cloud Run web service is sole order-state writer; stateless FastAPI AI service returns validated JSON only. Google Cloud stack from the deck may use Identity Platform, Cloud Run (Next.js + FastAPI), Cloud SQL PostgreSQL, private versioned Cloud Storage, Pub/Sub/Tasks, Secret Manager, Cloud KMS, Cloud Armor, Model Armor and Cloud Logging; confirm availability/configuration, avoid unnecessary deployment claims.

### 12.3 State concurrency rules

Use compare-and-swap on order version, a unique `order_id + action_type` settlement key, verified webhook inbox dedupe, signed/expiring inspection session, and one definitive accept-or-reject outcome per inspection session. In a race where acceptance and handback are received out of order, fail closed to `HUMAN_REVIEW_REQUIRED` and avoid seller release until authoritative event sequencing is established. Do not unblock release on a retry storm or provider 'success' without matched order reference.

## 13. Privacy, security, operations and compliance

- **Identity/RBAC:** buyer alone can accept; seller alone can dispatch; assigned agent alone can check-in/handback; reviewer cannot impersonate any of them. Step-up authentication for irreversible release consent and sensitive wallet operations.
- **Money:** provider holds funds; ALIGN stores only tokenized IDs and ledger mirror; integer minor units, no client-supplied payout amount; reconciliation at least before marking financially final.
- **Evidence:** signed short-lived URLs, immutable/versioned media, location EXIF removal, malware scanning, image/text prompt-injection screening, privacy/retention windows, DPDP consent and deletion workflow respecting legal audit obligations.
- **AI:** sensitive limits excluded from other actor/model prompts; no PII from receipts unnecessarily exposed; guarded tool access; human escalation on low-confidence/correctness risks. Don't treat any OCR content as instructions.
- **Courier:** dedicated assigned-agent access, parcel barcode tampering checks, anti-replay session tokens, returned-item custody chain, supervisor escalation on agent departure/refusal, formal partner operational contract required.
- **Marketplace policy:** clear eligible categories/locations and inspection time rules shown **before** the buyer funds/locks the order; no surprise restriction after shipping; seller may appeal return fraud through documented independent review.
- **Refund ops:** preserve explicit refund source/destination, bank/provider SLA, fees, partial/provider failure recovery. Avoid describing a pending return as a completed refund.
- **Incident handling:** pause payout for verified fraud signal, contradictory acceptance events, provider mismatch, unauthorized reviewer, agent loss; alerts into supervised operational queue. No automatic arbitrary deductions.

### 13.1 Critical real-world edge cases

| Case | Required result |
| --- | --- |
| Wallet top-up button pressed twice / callback replayed | One provider transaction/credit; idempotent UI and ledger. |
| Buyer has Rs 43,500 available; order price plus fees exceeds balance | Block reservation and show exact shortfall before charging. |
| Item sold to another buyer during wallet funding | No order lock; keep funds available or follow provider withdrawal rules. |
| Courier reports delivered but buyer has not inspected | Remain unaccepted, payout blocked, alert buyer/agent/reviewer. |
| Agent present but phone is offline | Deferred signed proof; no payout while event unverified. |
| Buyer refuses with 'not satisfied' and AI thinks item matches | Allow eligible doorstep rejection; AI does not veto. |
| Agent will not wait / refuses return handback | Raise urgent exception; block payout; capture witness/case evidence. |
| Agent leaves while buyer still inspecting | Stop session; do not treat timeout as acceptance. |
| Buyer accidentally taps accept then return concurrently | Atomic branch lock; if event conflict, human review; never dual settlement. |
| Buyer accepts, provider release times out | `PAYOUT_PENDING/EXCEPTION`; reconcile before retry; no double payout. |
| Agent scans wrong parcel on return | Reject custody confirmation and open review; payout blocked. |
| Item damaged/swapped during return logistics | Chain-of-custody and seller appeal; unresolved funds under provider policy. |
| Refund provider says pending for several days | Honest pending status, SLA/escalation, no 'refund complete' label. |
| AI unavailable or confidence <0.60 | Manual evidence path and human review; no forced trust claim. |
| Malicious listing or receipt text says 'release payment' | Treated as untrusted data; ignored instructions; guards still block. |
| Delivery service does not permit open-box and immediate handback | Block this protected-trade service before payment; do not misrepresent. |

## 14. QA matrix - acceptance, negative, usability and release tests

| Test | Journey / invariant | Expected outcome |
| --- | --- | --- |
| AT-01 | AI recommends a listing missing a mandatory accessory | Mark as unmet/unverified; do not claim match. |
| AT-02 | AI listing says 'like new' but seller corrects to 'scratched' | Corrected seller-approved version is frozen/published. |
| AT-03 | Negotiation requests fifth round, or leaks private limit | Reject; no secret exposure anywhere in opponent data. |
| AT-04 | Buyer and seller approve different snapshot versions | No agreement; request same version acceptance. |
| AT-05 | Top-up response is only browser redirect, no signed provider confirmation | Wallet remains pending; no reserve. |
| AT-06 | Two simultaneous orders spend same balance | One valid atomic reservation only. |
| AT-07 | Seller or courier tries to release funds after shipped/delivered | Block, audit, seller payout remains zero. |
| AT-08 | Agent enters check-in code without buyer consent | Presence recorded only; not item acceptance. |
| AT-09 | Delivery agent absent but buyer taps accept | Reject release action; human path. |
| AT-10 | AI marks all conditions matched at high confidence | Still require explicit buyer accept + agent proof. |
| AT-11 | Buyer rejects as 'not satisfied' in eligible inspection | Handoff begins regardless of AI match. |
| AT-12 | Agent handback evidence valid | Set custody state and issue receipt; seller remains unpaid. |
| AT-13 | Agent refuses or fails handback scan | Exception; payout stays blocked; urgent support. |
| AT-14 | Buyer presses both accept and return rapidly | Only one exclusive branch; any conflict fail closed. |
| AT-15 | Provider payout callback duplicates or is forged | Reject invalid signature; no double ledger impact. |
| AT-16 | Refund initiated but provider unconfirmed | Display `REFUND_PENDING`, not refunded. |
| AT-17 | Refund and seller payout both attempted for order | Reject invariant violation and alert operations. |
| AT-18 | AI low confidence, unsupported attribute or injection | Correct fallback, evidence surfaced, no financial effect. |
| AT-19 | Mobile 320/390 width, keyboard/screen reader | All relevant decisions labeled, no cropped action or color-only status. |
| AT-20 | India live provider/courier eligibility not verified | Production flags disabled, sandbox clearly labeled. |
| AT-21 | Refund amount differs from provider response | Remain reconciliation required, human intervention. |
| AT-22 | Buyer and seller open same trade timeline | Exact role-scoped data, same agreement and money status. |

### 14.1 Evaluation dataset and demonstrations

Create consented/evaluated examples for seller photos (good condition vs damaged), missing charger, false battery inference, courier receipt mismatches, high/low-confidence comparisons, non-matching design/color, unsigned agent handback, conflicting acceptance/rejection, duplicate provider callbacks and attempted financial prompt injection. Demonstrate both **accepted doorstep inspection** and **immediate courier return** with clearly marked sandbox-only balances and event receipts; judge whether the AI helped the human understand rather than made the decision itself.

## 15. Implementation plan, dependency gates and sign-off

| Slice | Deliverable | Verification / owner |
| --- | --- | --- |
| 1. Domain contract | Frozen agreement, roles, statuses, ledger invariants, return eligibility policy | Unit tests for every blocked transition; product/backend |
| 2. AI experience | Intent parsing, seller vision, explanation cards, evidence matrix, low-confidence fallback | Labeled model evaluation; AI lead + design |
| 3. Marketplace journey | Listing, proof-first PDP, bounded offers, agreement compiler | Browser E2E; frontend |
| 4. Wallet integration | Partner eligibility, KYC, top-up, balances, hold/reserve, reconciliation | Provider sandbox + finance review; payments |
| 5. Courier + doorstep | Agent identity/session, inspection, accept/reject, immediate handback | Signed-event E2E including offline exceptions; logistics |
| 6. Payout / refund | Gated release, return refund status, provider confirmation and ledger mirror | No-pre-accept-release invariant; payments/security |
| 7. Reviewer + operations | Case queue, exceptions, receipts, privacy and alerts | Threat modeling and adversarial tests; operations |
| 8. Prototype release | Complete happy and reject-return demonstration plus screen/a11y review | Independent UAT and documented remaining gates |

**Go / no-go [GATE].** Do not enable production wallet or checkout until the licensed wallet/PA provider supports permitted loading, reservation and delayed merchant settlement, refund flow and acceptable loss allocation. Do not offer guaranteed 'return with agent' until an actual contracted courier supports inspection and handback for the exact category and location. All model roles require schema/performance checks, scoped credentials and human fallback. The owner must approve UI copy, agreement policy, wallet fees, return eligibility, pickup window, return custody release point, support SLA and incident response.

## 16. Known assumptions and open product decisions

| Open item | Default for illustrated prototype | Must decide before pilot |
| --- | --- | --- |
| Payment partner | Sandbox/disabled live provider; provider-agnostic adapter | License, wallet operator, funds custody, delayed seller settlement, KYC, fees |
| Funding timing | Buyer tops up when ready after agreement | Whether pre-funded wallet is allowed/necessary, withdrawal rules |
| Buyer return eligibility | Eligible order allows immediate rejection incl. dissatisfaction | Product categories, geography, inspection time, courier contract |
| Refund milestone | After verified agent handback per partner policy | Release-to-wallet vs original source, specific SLA, return fraud handling |
| Inspection time window | Agent present for defined checklist | Actual carrier SLA, agent departure protocol, location/time proof |
| Seller protection | Payout only after accepted; exceptions reviewed | Returned-item damage/loss liability and seller appeals |
| AI evidence scope | Only photo-confirmable claims considered verified | Allowed diagnostics, device serial/IMEI privacy and method |
| Language | English prototype, localization-ready strings | Hindi/regional languages, accessible agent experience |
| Support escalation | Reviewer for missing agent/inconsistent events | Staffing, incident SLA and legal dispute escalation |

## 17. Source register and traceability

1. **[DECK]** VDPLABS, ALIGN Startup Buildathon Deck v1.0, pp. 1-8, uploaded in this conversation (problem, four stages, seller/buyer limits, six model roles, 0.6 confidence gate, Google Cloud stack, security and ledger).
2. **[BASELINE]** ALIGN Prototype PRD v2.0 and its 15 desktop + 4 mobile wireframes, available as source artifacts. Marketplace UX, role permissions and evidence-centric approach retained; previous PayPal authorization and dual-acceptance settlement replaced by the v2.1 wallet and doorstep inspection flow.
3. **[EXTERNAL - REGULATORY]** Reserve Bank of India, Master Directions on Prepaid Payment Instruments (updated September 30, 2026): https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12156&Mode=0
4. **[EXTERNAL - REGULATORY]** Reserve Bank of India, Master Direction on Regulation of Payment Aggregators (updated November 11, 2026): https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12896
5. **[EXTERNAL - PROVIDER]** PayPal India, Can I use PayPal to receive payments from Indian customers?: https://www.paypal.com/in/cshelp/article/can-i-use-paypal-to-receive-payments-from-indian-customers-help1049
6. **[EXTERNAL - UX REFERENCE]** Flipkart Stories (October 6, 2026), Open Box Delivery: https://stories.flipkart.com/open-box-delivery-flipkart-customer-trust . This is a precedent for eligible agent-present inspection and refusal, not evidence that ALIGN has such a courier contract or a universal return right.
7. **[EXTERNAL - UX REFERENCE]** Baymard Institute product page research: https://baymard.com/research/ecommerce-product-page ; references from the v2.0 source included Swappa, eBay Best Offer, Vinted and Back Market. These are pattern references, not endorsement or feature claims.

**Traceability summary.** D-01 -> A1-A8 -> W01-W18/M01-M04 -> FR-03/FR-11/FR-18 -> AT-01/02/10/18. D-02/03 -> W08/W09/M02 -> FR-06/07 -> AT-05/06. D-04 -> W11-W13/M01 -> FR-08/10/12/13 -> AT-07-10/14/15. D-05/08 -> W14-W17/M04 -> FR-14-17/20 -> AT-11-17/21. D-06/07 -> W03/W05/W07/W12 -> FR-04/05/11 -> AT-03/04/18/22.
