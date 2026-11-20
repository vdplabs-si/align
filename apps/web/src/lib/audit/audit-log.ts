/**
 * Append-only audit trail (FR-01, FR-20, SECURITY.md "Logging").
 *
 * Entries hold ids, the action, the outcome and a few scalar details. Callers pass the
 * fields an auditor needs, never a whole domain object, so private limits, tokens and
 * balances have no path into the log. The Prisma-backed log on AlloyDB keeps the same
 * shape with an insert-only table.
 */
import type { Principal } from "../authz/policy";

export type AuditValue = string | number | boolean;

export interface AuditActor {
	readonly kind: Principal["kind"];
	readonly userId?: string;
	readonly role?: string;
}

export interface AuditEntry {
	readonly seq: number;
	readonly at: number;
	readonly actor: AuditActor;
	readonly action: string;
	/** Resource id, for example `trade:t-1` or `order:o-1`. */
	readonly target: string;
	readonly allowed: boolean;
	readonly reason?: string;
	readonly detail?: Readonly<Record<string, AuditValue>>;
}

export type AuditInput = Omit<AuditEntry, "seq">;

export interface AuditLog {
	record(entry: AuditInput): AuditEntry;
	entries(target?: string): readonly AuditEntry[];
}

export class MemoryAuditLog implements AuditLog {
	private readonly rows: AuditEntry[] = [];
	record(entry: AuditInput): AuditEntry {
		const row = Object.freeze({ ...entry, seq: this.rows.length + 1 });
		this.rows.push(row);
		return row;
	}
	entries(target?: string): readonly AuditEntry[] {
		return target === undefined
			? [...this.rows]
			: this.rows.filter((r) => r.target === target);
	}
}

/** The audit identity of a principal: ids and role only. */
export function auditActor(p: Principal): AuditActor {
	return p.kind === "user"
		? { kind: "user", userId: p.userId, role: p.role }
		: { kind: p.kind };
}
