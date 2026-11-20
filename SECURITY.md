# Security Policy

## Status

ALIGN is a **pre-release Buildathon prototype**. It has no production deployment and moves no real money. Live payment
and courier integrations stay disabled behind fail-closed flags (`PAYMENTS_LIVE_ENABLED`, `COURIER_LIVE_ENABLED`) until
the launch gates in PRD §4.3 and §15 are signed off.

## Reporting a vulnerability

**Don't open a public issue.** Report it privately through this repository's **Security → Report a vulnerability**
(GitHub private vulnerability reporting).
<!-- TODO(owner): add a security contact email and confirm the response target below. -->

Please include:
- The affected component, commit or URL
- Steps to reproduce
- Which rule or invariant it breaks (see the classes below)
- Any proof of concept

Don't access other people's data, move real money or degrade shared environments while testing.

We aim to acknowledge reports within **5 business days** and will agree a fix and disclosure timeline with you.
Reporters are credited in the advisory unless they'd rather not be.

### Highest-priority vulnerability classes

1. **Payout without verified buyer acceptance**, or both a payout and a refund on one order (PRD D-04, AT-07, AT-17).
2. **Authorization bypass:** acting as another user or role, an agent check-in treated as acceptance, or reviewer
   impersonation (FR-01, AT-08, AT-09).
3. **Forged or replayed provider webhooks**, or an idempotency bypass that changes ledger state (AT-05, AT-15).
4. **Leakage** of the buyer's ceiling or the seller's floor, PII or evidence to the wrong party, including through
   AI prompts, outputs or logs (FR-04, AT-03).
5. **Prompt injection** through text, images or OCR'd receipts that changes state or gets past a guard (FR-18, AT-18).
6. **Evidence and media flaws:** malware, EXIF/GPS leaks, path traversal through evidence refs, or unsigned or long-lived URLs.

## Security model

### Trust boundaries (planned architecture, PRD §12)

```text
 Browser / agent app ──session cookie + CSRF──▶ apps/web (Cloud Run) ──OIDC (IAM invoker)──▶ services/ai (Cloud Run)
   UNTRUSTED                                     sole state writer                           stateless, no DB, no payment keys
                                                   │
                                                   ├──▶ AlloyDB (via Prisma): orders, ledger mirror, audit, embeddings
                                                   ├──▶ Cloud Storage: private, versioned evidence; short-lived signed URLs
                                                   └──▶ Payment partner (server-only keys) ◀── signed webhooks (verify first)
```

- **Untrusted:** everything from browsers and agent devices; all user content (listings, photos, chat, receipts);
  all model output; webhook bodies until verified.
- **`apps/web` is the only holder** of DB write credentials and payment-provider keys. No browser calls the payment
  partner with privileged keys.
- **`services/ai` holds no DB access and no payment keys.** It returns JSON, which `apps/web` validates before recording it.

### Required controls

**Money** (PRD §7, §12.3, §13)
- The partner holds funds. ALIGN stores tokenized IDs and a reconciled ledger mirror only.
- Use integer minor units, and compute amounts on the server. Never accept a client-supplied payout or refund amount.
- Every money call carries an idempotency key. Settlement is unique per `(order_id, action_type)`, and webhooks pass through a deduplicating inbox.
- Before applying a webhook, check its signature, timestamp tolerance, expected order state and a matching order reference. Reject it otherwise.
- Enforce the §7.1 balance invariants in code and in reconciliation. A violation raises an alert and sets `RECONCILIATION_REQUIRED`.
- Never show `SELLER_PAID` or `REFUNDED` until the provider confirms and the ledger matches.
- Pause payouts on a verified fraud signal, contradictory acceptance events, a provider mismatch or an unauthorized reviewer.

**AI** (PRD §5.2, §13)
- Pipeline: schema validation → role authorization → confidence gate (`< 0.60` → human) → independent business guards
  → server-recorded output. Allow one repair attempt for malformed JSON and never relax the schema.
- Strip unknown fields. Evidence refs are opaque IDs, never raw paths or URLs.
- Prompts exclude private limits, secrets, identity data and unrelated users' data. Log the model ID, prompt version
  and refs, never raw PII.
- Treat all OCR, image and text input as data. Screen it for injection (Model Armor or an equivalent).
- No assistant may impersonate the courier or ask for financial OTPs.

**Evidence and media**
- Private bucket with object versioning, signed URLs issued per request after an authorization check, and EXIF/GPS
  stripped on upload (FR-02).
- Malware scanning, content-type and size validation, and server-generated object names.

**Identity and access:** see [`docs/AUTH.md`](docs/AUTH.md). Deny by default, authorize every transition on the server
(FR-01), require step-up for acceptance and sensitive wallet actions, and audit every mutation and every denial.

**Data protection**
- Follow India's DPDP Act: consent, purpose limitation, and a deletion workflow that respects legal audit retention.
  Retention windows are still to be set with counsel.
- Minimize PII taken from receipts and mask it in logs. Analytics events never include private limits or raw evidence (PRD §10).

**Secrets and configuration**
- No secrets in git. `.env.example` lists names only. In the cloud, use Secret Manager, with Cloud KMS for signing keys.
  Rotate immediately on suspected exposure.
- Feature flags fail closed and default to `false`.

**Supply chain**
- Commit `bun.lock`, and install in CI with `bun install --frozen-lockfile`. Pin versions exactly.
- bun blocks dependency lifecycle scripts unless the package is in `trustedDependencies`. Review every addition.
- Run `bun audit` in CI. `services/ai` pins dependencies through `uv.lock`. Enable Dependabot or Renovate once the repo is hosted.

**Web**
- Use CSP, HSTS and `frame-ancestors 'none'`. Cookies are `Secure`, `HttpOnly` and `SameSite`, and every mutation has
  CSRF protection.
- Rate-limit sign-in, offers, top-ups and the webhook endpoint (Cloud Armor).

## Security tests

These negative tests must exist and pass before the related slice ships (PRD §14):

| Threat | Tests |
| --- | --- |
| Payout without acceptance | AT-07, AT-09, AT-10, FR-08 |
| Double spend or double settlement | AT-06, AT-14, AT-17 |
| Forged, replayed or mismatched provider events | AT-05, AT-15, AT-16, AT-21 |
| Check-in treated as consent | AT-08 |
| Private limit leakage | AT-03 |
| Prompt injection or low confidence | AT-18, plus the §13.1 "receipt says release payment" case |
| Cross-role access | FR-01: every endpoint × role returns 403 with no mutation, and the attempt is audited |

Slice 7 (PRD §15) adds threat modeling and adversarial tests on top.

## Review checklist for money, auth, webhook and AI-boundary changes

- [ ] Which rule in AGENTS.md or invariant in PRD §7.1 could this break? Is there a negative test for it?
- [ ] Is authorization checked on the server for role **and** resource relationship (for example, the buyer of *this* order)?
- [ ] Do state changes use idempotency keys and compare-and-swap on the order version?
- [ ] Does it fail closed on timeout, error or ambiguity?
- [ ] Are private limits, PII and secrets kept out of logs, prompts, errors and analytics?
- [ ] Is untrusted input validated at the boundary (zod or pydantic) with unknown fields stripped?
- [ ] Does the UI copy avoid overclaiming ("paid", "refunded", "escrow", "guaranteed")?

## Launch gates

These aren't vulnerabilities, but they block any live launch (PRD §4.3, §15):
- A licensed PPI or payment-aggregator partner that supports reservation, delayed settlement and refunds
- A courier contract that allows open-box inspection and immediate handback
- Counsel review against the RBI directions on prepaid payment instruments and payment aggregators
