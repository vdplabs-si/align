/**
 * Prisma 8 configuration for the ALIGN contract space (AlloyDB for PostgreSQL + pgvector).
 *
 * DATABASE_URL is read from packages/db/.env or apps/web/.env.local (both gitignored),
 * never from this file. `contract emit` and `migration plan` work offline; only
 * `db migrate` / `db verify` connect, and only when you run them.
 */
import { definePrismaConfig } from "@prisma/cli-engine";
import pgvector from "@prisma/orm-extension-pgvector/control";
import { defineConfig as ormConfig } from "@prisma/orm-postgres/config";
import { config } from "dotenv";

config({ path: [".env", "../../apps/web/.env.local"], quiet: true });

const env = process.env as { DATABASE_URL?: string };

export default definePrismaConfig({
	orm: ormConfig({
		contract: "./src/prisma/contract.prisma",
		extensions: [pgvector],
		db: { connection: env.DATABASE_URL ?? "" },
	}),
});
