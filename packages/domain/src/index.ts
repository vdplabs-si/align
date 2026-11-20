// Public entry point of @align/domain.
// Deliberately NOT exported: issueAuthorization (only the order state machine mints payout/refund authorizations)
// and markVerified (only the provider-webhook module may import it, from "@align/domain/provider-boundary").
export * from "./agreement";
export type {
	PayoutAuthorization,
	RefundAuthorization,
} from "./authorization";
export * from "./errors";
export * from "./ledger";
export * from "./money";
export * from "./negotiation";
export * from "./order";
export type { ProviderEvent, Verified } from "./provider-boundary";
export * from "./result";
