/**
 * The AlloyDB client for apps/web, the sole writer of order, wallet-mirror and ledger
 * state (AGENTS.md). Nothing connects at import time: call `createDb(url)` once per
 * process with DATABASE_URL (direct with `sslmode=require`, or `127.0.0.1` through the
 * AlloyDB Auth Proxy). pgvector's codec and similarity operations are registered here.
 */
import pgvector from "@prisma/orm-extension-pgvector/runtime";
import postgres from "@prisma/orm-postgres/runtime";
import { contractFromJson } from "@prisma/orm-postgres/static";
import type { Contract } from "./contract.d.js";
import contractJson from "./contract.json" with { type: "json" };

export const contract = contractFromJson<Contract>(contractJson);

export function createDb(url: string) {
	return postgres({ contract, url, extensions: [pgvector] });
}

export type AlignDb = ReturnType<typeof createDb>;
