/**
 * Operations alerts (PRD §13 incident handling, AT-17, AT-21).
 *
 * Anything that fails closed and needs a person (a settlement conflict, an amount
 * mismatch, a failed payout, a stale refund) raises an alert. The reviewer queue
 * (slice 7) turns alerts into cases. Alerts hold ids and reason codes only.
 */
export type AlertKind =
	| "settlement_conflict"
	| "reconciliation_required"
	| "payout_failed"
	| "refund_failed"
	| "settlement_refused"
	| "stale_settlement"
	| "decision_conflict"
	| "handback_failed"
	| "unknown_reference";

export interface OpsAlert {
	readonly seq: number;
	readonly at: number;
	readonly kind: AlertKind;
	readonly orderId?: string;
	readonly reason: string;
}

export interface OpsAlerts {
	raise(alert: Omit<OpsAlert, "seq">): OpsAlert;
	list(orderId?: string): readonly OpsAlert[];
}

export class MemoryOpsAlerts implements OpsAlerts {
	private readonly rows: OpsAlert[] = [];
	raise(alert: Omit<OpsAlert, "seq">): OpsAlert {
		const row = Object.freeze({ ...alert, seq: this.rows.length + 1 });
		this.rows.push(row);
		return row;
	}
	list(orderId?: string): readonly OpsAlert[] {
		return orderId === undefined
			? [...this.rows]
			: this.rows.filter((a) => a.orderId === orderId);
	}
}
