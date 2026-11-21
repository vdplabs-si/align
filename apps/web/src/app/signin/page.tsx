import {
	Card,
	ErrorNote,
	Field,
	PageHeader,
	Submit,
} from "../../components/ui";
import { DEMO_USERS } from "../../lib/auth/demo-users";
import { signInAvailable } from "../../server/session";
import { signInAction } from "../actions";

export default async function SignIn({
	searchParams,
}: {
	searchParams: Promise<{ error?: string }>;
}) {
	const { error } = await searchParams;
	const available = signInAvailable();
	return (
		<>
			<PageHeader
				eyebrow="Sandbox sign-in"
				title="Sign in"
				subtitle="Pick a demo person. Each has their own PIN."
			/>
			<ErrorNote reason={available ? error : "sign_in_disabled"} />
			<Card className="max-w-xl">
				<form action={signInAction}>
					<fieldset className="mb-4">
						<legend className="mb-2 font-semibold">
							Who are you in this demo?
						</legend>
						{DEMO_USERS.map((u, i) => (
							<label
								key={u.userId}
								className="flex min-h-11 items-center gap-3 rounded-xl px-2 hover:bg-(--color-page)"
							>
								<input
									type="radio"
									name="userId"
									value={u.userId}
									defaultChecked={i === 0}
									required
									className="h-5 w-5"
								/>
								<span>
									{u.displayName}{" "}
									<span className="text-sm text-(--color-muted-ink)">
										({u.role.replace("_", " ")})
									</span>
								</span>
							</label>
						))}
					</fieldset>
					<Field
						label="PIN"
						name="pin"
						type="password"
						inputMode="numeric"
						autoComplete="current-password"
						hint="Demo PINs are set in SANDBOX_DEMO_PINS in apps/web/.env.local. Five wrong tries lock the user for 15 minutes."
					/>
					<Submit>Sign in</Submit>
				</form>
			</Card>
		</>
	);
}
