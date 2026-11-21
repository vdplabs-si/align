# @align/db: data contract and AlloyDB client

AlloyDB for PostgreSQL is ALIGN's only database, for relational data and for the vector store (pgvector). Access goes
through **Prisma 8** (`prisma@8.0.0-rc.34`, `@prisma/orm-postgres@8.0.0-rc.24`, pinned exactly). The schema is
declared once in [`src/prisma/contract.prisma`](src/prisma/contract.prisma); Prisma generates everything else. There
are no hand-written SQL scripts.

| File                                        | What it is                                                                     | Edit it?                               |
| ------------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------- |
| `src/prisma/contract.prisma`                | The data contract (PSL): every table, enum, index and the `vector(768)` column | Yes, this is the source                |
| `src/prisma/contract.json`, `contract.d.ts` | Compiled contract and its types                                                | No: `bun run db:emit` regenerates them |
| `migrations/app/<timestamp>_<name>/`        | Migration packages planned from contract changes                               | No: `bun run db:plan` writes them      |
| `migrations/pgvector/`                      | pgvector's own migrations (`CREATE EXTENSION IF NOT EXISTS vector`)            | No: shipped by the extension           |
| `src/prisma/db.ts`                          | `createDb(url)`: the typed client with pgvector registered                     | Yes                                    |
| `prisma.config.ts`                          | Contract path, pgvector extension, connection from `DATABASE_URL`              | Rarely                                 |

Generated files are committed as Prisma writes them. Don't reformat them: migration packages carry content hashes.

## Design rules the contract encodes

- **Integer paise.** Every amount is `int8` read as a JS number. No floats, and no amount comes from a client.
- **Compare-and-swap.** `order`, `trade`, `wallet` and `review_case` carry a `version` column. Writes match on it.
- **Private limits are isolated.** `listing_private` and `trade_private_limit` have no back-reference from `listing` or
  `trade`, so no listing or trade query, include or join can carry a private limit (FR-04, AT-03).
- **Webhook inbox.** `provider_event.eventId` is the primary key and the payload hash is stored, so a duplicate is
  ignored and a reused id with another payload is a conflict (AT-15).
- **One settlement per order and kind.** `settlement` has the key `(orderId, kind)` and a unique idempotency key (D-03).
- **Committed history only.** `order_timeline_entry` gets one row per committed order version (FR-19).
- **Doorstep secrets are hashed.** `order_doorstep` stores only the hash of the buyer's check-in code.
- **AI advice is traceable, not authoritative.** `ai_advice_record` keeps role, versions, outcome and evidence ids,
  never the input data (FR-18, D-06).
- **Vector search.** `listing_version.embedding` is `vector(768)`. apps/web writes it; the AI service never writes to
  the database.

## Commands

Run from the repository root (`npm run ...` works the same):

```bash
bun run db:emit      # regenerate contract.json and contract.d.ts after editing contract.prisma (offline)
bun run db:plan -- --name <slug>   # plan a migration from the contract change (offline)
bun run db:check     # verify migration integrity (offline)
bun run db:status    # what has run on the database (needs DATABASE_URL)
bun run db:migrate   # apply planned migrations to AlloyDB (needs DATABASE_URL)
bun run db:verify    # check the live schema matches the contract (needs DATABASE_URL)
```

Set `PRISMA_TELEMETRY_DISABLED=1` if you don't want the CLI to send anonymous usage data.

## Connecting to the AlloyDB dev cluster

`DATABASE_URL` is read from `packages/db/.env` or `apps/web/.env.local`. Both are gitignored, and the real value never
goes in git. There are two ways in:

1. **Direct public IP.** Add your network to the instance's _Authorized external networks_ (AlloyDB → cluster →
   instance → Edit → Connectivity). Then use
   `postgresql://USER:PASSWORD@<public DNS name>:5432/postgres?sslmode=require`.
2. **AlloyDB Auth Proxy.** This needs outbound port 5433 and a Google login with the AlloyDB Client role. Run
   `gcloud auth application-default login`, then
   `alloydb-auth-proxy "projects/<project>/locations/<region>/clusters/<cluster>/instances/<instance>" --public-ip --port 5432`,
   and use `postgresql://USER:PASSWORD@127.0.0.1:5432/postgres?sslmode=disable`.

Then run `bun run db:migrate` once to create the schema and the `vector` extension.

## Status

The contract, the generated client types and the baseline migration (`20261121T0458_align_baseline`) are done and
pass `prisma migration check`. Nothing has been applied to AlloyDB yet: from the dev laptop, port 5432 to the
instance's public IP timed out and port 5433 was open, so it needs option 1 or 2 above. The apps/web services still
run on their in-memory repositories. The Prisma-backed repositories plug in behind the same interfaces once a database
is reachable for their tests.
