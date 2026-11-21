/**
 * Release mode and live-integration flags (FR-21, AT-20, PRD §16 go/no-go gate).
 *
 * The prototype has no contracted payment partner or courier, so it always runs in
 * sandbox mode, clearly labelled. A live flag set to anything other than "false" (or
 * left unset) is not a way to go live: the app refuses to run money or courier flows
 * and says so (fail closed). Production without live partners is still sandbox.
 */
import { err, ok, type Result } from "@align/domain";

export type FlagError =
	| "live_payments_not_available"
	| "live_courier_not_available";

export interface ReleaseMode {
	readonly mode: "sandbox";
	readonly banner: string;
}

export const SANDBOX_BANNER =
	"Sandbox prototype. Balances, payments, courier and AI outputs are simulated. No real money moves.";

const isOn = (v: string | undefined) => v !== undefined && v !== "false";

export function releaseMode(env: {
	readonly PAYMENTS_LIVE_ENABLED?: string | undefined;
	readonly COURIER_LIVE_ENABLED?: string | undefined;
}): Result<ReleaseMode, FlagError> {
	if (isOn(env.PAYMENTS_LIVE_ENABLED))
		return err("live_payments_not_available");
	if (isOn(env.COURIER_LIVE_ENABLED)) return err("live_courier_not_available");
	return ok({ mode: "sandbox", banner: SANDBOX_BANNER });
}
