#!/usr/bin/env node
// ALIGN build-loop judge. Deterministic; the exit code is final:
//   0 = slice gate PASS   3 = iteration PASS with pending items   1 = FAIL   2 = usage error
//
//   bun run verify --slice 1              slice gate: every check must pass
//   bun run verify --slice 1 --iteration  iteration gate: missing IDs, coverage floor and judge approval are pending
//
// Trust model (hardened after the 2026-11-20 security review):
//  - The contract is read from the `loop-baseline` tag, never from the working tree.
//  - Judge code and the config it relies on are compared with the `judge-baseline` tag, which only the human owner
//    creates (after reviewing this file). Until it exists the slice gate fails.
//  - Tools run from node_modules with fixed flags; workspace scripts and workspace bunfig.toml are not trusted.
//  - Requirement IDs count only from executed, passing tests with assertions, in non-ignored files.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTRACT = ".claude/plans/align-acceptance.json";
const BASELINE_TAG = "loop-baseline";
const JUDGE_TAG = "judge-baseline";
const BIOME_VERSION = "2.6.8";
const MAX_IDS_PER_TEST = 2;
const OUT_DIR = path.join(os.tmpdir(), "align-verify");
/** Files the judge's verdict depends on. Changes need the owner to review and move `judge-baseline`. */
const PROTECTED = [
	"scripts/verify.mjs",
	"scripts/judge_pytest_plugin.py",
	CONTRACT,
	"biome.json",
	"tsconfig.base.json",
	"bunfig.toml",
	".gitignore",
	".claude/settings.json",
	"AGENTS.md",
	"docs/PRD.md",
];

const argv = process.argv.slice(2);
const sliceArg = argv.indexOf("--slice");
const sliceId = sliceArg === -1 ? Number.NaN : Number(argv[sliceArg + 1]);
const iterationMode = argv.includes("--iteration");
if (!Number.isInteger(sliceId)) {
	console.error("usage: verify --slice <n> [--iteration]");
	process.exit(2);
}

function run(cmd, args, cwd = ROOT, env = {}) {
	const r = spawnSync(cmd, args, {
		cwd,
		encoding: "utf8",
		env: { ...process.env, ...env, FORCE_COLOR: "0", NO_COLOR: "1" },
		maxBuffer: 64 * 1024 * 1024,
	});
	return { code: r.error ? 127 : (r.status ?? 1), out: r.error ? String(r.error) : `${r.stdout ?? ""}${r.stderr ?? ""}` };
}
const git = (...args) => run("git", args);
const lines = (s) => s.split(/\r?\n/).filter(Boolean);
const tail = (s, n = 15) => s.trim().split(/\r?\n/).slice(-n).join("\n");
const posix = (p) => p.split(path.sep).join("/");

/** @type {{check: string, status: 'pass'|'fail'|'pending', detail: string}[]} */
const results = [];
const record = (check, status, detail = "") => results.push({ check, status, detail });
const gate = (ok) => (ok ? "pass" : iterationMode ? "pending" : "fail");

// ---------------------------------------------------------------- contract (from the tag, not the working tree)
if (git("rev-parse", "-q", "--verify", `refs/tags/${BASELINE_TAG}`).code !== 0) {
	console.error(`tag ${BASELINE_TAG} not found`);
	process.exit(1);
}
const contractAtTag = git("show", `${BASELINE_TAG}:${CONTRACT}`);
if (contractAtTag.code !== 0) {
	console.error(`cannot read ${CONTRACT} at ${BASELINE_TAG}`);
	process.exit(1);
}
const contract = JSON.parse(contractAtTag.out);
const slice = contract.slices.find((s) => s.id === sliceId);
if (!slice) {
	console.error(`no slice ${sliceId} in ${CONTRACT}@${BASELINE_TAG}`);
	process.exit(2);
}
const sameBytes = (file, ref) => {
	const atRef = git("show", `${ref}:${file}`);
	const local = path.join(ROOT, file);
	return atRef.code === 0 && fs.existsSync(local) && fs.readFileSync(local, "utf8").replace(/\r\n/g, "\n") === atRef.out.replace(/\r\n/g, "\n");
};
record("acceptance contract matches loop-baseline", sameBytes(CONTRACT, BASELINE_TAG) ? "pass" : "fail");

// ---------------------------------------------------------------- repository hygiene
const branch = git("rev-parse", "--abbrev-ref", "HEAD").out.trim();
record(`on slice branch ${slice.branch}`, branch === slice.branch ? "pass" : "fail", branch === slice.branch ? "" : `HEAD is ${branch}`);

const hiddenFlags = lines(git("ls-files", "-v", "--", ...PROTECTED).out).filter((l) => /^[a-zS]/.test(l));
record("protected files not hidden from git (skip-worktree / assume-unchanged)", hiddenFlags.length ? "fail" : "pass", hiddenFlags.join("\n"));

if (git("rev-parse", "-q", "--verify", `refs/tags/${JUDGE_TAG}`).code !== 0) {
	record("judge approved by owner (judge-baseline tag)", gate(false), `create after reviewing the judge: git tag ${JUDGE_TAG}`);
} else {
	const changed = PROTECTED.filter((f) => !sameBytes(f, JUDGE_TAG));
	record("judge and trusted config match judge-baseline", changed.length ? "fail" : "pass", changed.join(", "));
}

const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$|_test\.py$/;
const deletedCommitted = git("log", "--no-renames", "--diff-filter=D", "--name-only", "--format=", `${BASELINE_TAG}..HEAD`);
const deletedWorking = git("diff", "--no-renames", "--diff-filter=D", "--name-only", "HEAD");
const deleted = [...lines(deletedCommitted.out), ...lines(deletedWorking.out)].filter((f) => TEST_FILE.test(f));
const gitOk = deletedCommitted.code === 0 && deletedWorking.code === 0;
record("no test files deleted or renamed away", gitOk && !deleted.length ? "pass" : "fail", gitOk ? deleted.join(", ") : "git query failed");

const TOOL_CACHES = /(^|\/)(node_modules|\.venv|__pycache__|\.pytest_cache|\.ruff_cache|\.mypy_cache)(\/|$)|(^|\/)\.coverage$/;
const ignored = lines(git("status", "--porcelain", "--ignored", "--", ...slice.workspaces).out)
	.filter((l) => l.startsWith("!! ") && !TOOL_CACHES.test(l.slice(3)))
	.map((l) => l.slice(3));
record("no gitignored files inside workspaces (they would run unseen)", ignored.length ? "fail" : "pass", ignored.join("\n"));

const workspaceBunfig = slice.workspaces.filter((ws) => fs.existsSync(path.join(ROOT, ws, "bunfig.toml")));
record("no workspace bunfig.toml (test/coverage config is judge-owned)", workspaceBunfig.length ? "fail" : "pass", workspaceBunfig.join(", "));

// ---------------------------------------------------------------- source scans
const visibleFiles = lines(git("ls-files", "-co", "--exclude-standard").out);
const SOURCE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|py)$/;
const inWorkspace = (f) => slice.workspaces.some((ws) => f === ws || f.startsWith(`${ws}/`));
const FORBIDDEN = [
	["skipped, focused or conditional test", /\b(?:it|test|describe)\s*\.\s*(?:skip|only|todo|failing|fixme|skipIf|todoIf|if)\b/],
	["skipped test (x-prefix)", /\bx(?:it|test|describe)\s*\(/],
	["test modifier taken by destructuring or computed access", /\{[^}]*\b(?:skip|only|todo|skipIf|todoIf)\b[^}]*\}\s*=\s*(?:test|it|describe)\b|\b(?:test|it|describe)\s*\[/],
	["skipped pytest", /@pytest\.mark\.(?:skip|skipif|xfail)\b|\bpytest\.(?:skip|xfail)\s*\(/],
	["type/lint suppression", /@ts-(?:ignore|expect-error|nocheck)\b|eslint-disable|biome-ignore|#\s*type:\s*ignore|#\s*noqa\b/],
	["coverage exclusion pragma", /pragma:\s*no\s*cover|istanbul\s+ignore|[cv]8\s+ignore/],
];
const hits = [];
for (const f of visibleFiles.filter((f) => inWorkspace(f) && SOURCE_EXT.test(f))) {
	const full = path.join(ROOT, f);
	if (!fs.existsSync(full)) continue;
	fs.readFileSync(full, "utf8").split(/\r?\n/).forEach((line, i) => {
		for (const [label, re] of FORBIDDEN) if (re.test(line)) hits.push(`${f}:${i + 1} ${label}`);
	});
}
record("no skips, focus, conditional tests or suppressions", hits.length ? "fail" : "pass", hits.slice(0, 20).join("\n"));

// Live flags: anywhere in the repo, the only accepted values are false / 0 / empty.
const flagHits = [];
const FLAG = /\b(?:PAYMENTS|COURIER)_LIVE_ENABLED\b\s*[:=]\s*["'`]?([^"'`\s,;)}]*)/g;
for (const f of visibleFiles.filter((f) => f !== "scripts/verify.mjs" && !/\.(png|jpe?g|docx|pdf|lock)$/.test(f))) {
	const full = path.join(ROOT, f);
	if (!fs.existsSync(full) || fs.statSync(full).size > 2_000_000) continue;
	for (const m of fs.readFileSync(full, "utf8").matchAll(FLAG))
		if (!["false", "0", ""].includes(m[1].toLowerCase())) flagHits.push(`${f}: ${m[0]}`);
}
record("live provider flags off everywhere", flagHits.length ? "fail" : "pass", flagHits.join("\n"));

// ---------------------------------------------------------------- workspace checks (trusted binaries, fixed flags)
const TSC = path.join(ROOT, "node_modules/typescript/bin/tsc");
const BIOME = path.join(ROOT, "node_modules/@biomejs/biome/bin/biome");
const biomeVersion = run(process.execPath, [BIOME, "--version"]).out;
const biomeOk = fs.existsSync(BIOME) && biomeVersion.includes(BIOME_VERSION);
record(`biome ${BIOME_VERSION} installed`, biomeOk ? "pass" : "fail", biomeOk ? "" : tail(biomeVersion, 3));

/** @type {{ws: string, junit: string, lcov: string}[]} */
const testOutputs = [];
fs.mkdirSync(OUT_DIR, { recursive: true });

function checkTsWorkspace(ws) {
	const dir = path.join(ROOT, ws);
	const tsconfig = path.join(dir, "tsconfig.json");
	const shown = run(process.execPath, [TSC, "-p", tsconfig, "--showConfig"]);
	let cfgProblem = shown.code === 0 ? "" : tail(shown.out);
	if (!cfgProblem) {
		const cfg = JSON.parse(shown.out);
		const files = new Set((cfg.files ?? []).map((f) => posix(path.resolve(dir, f))));
		const missing = visibleFiles.filter((f) => f.startsWith(`${ws}/`) && /\.tsx?$/.test(f)).filter((f) => !files.has(posix(path.join(ROOT, f))));
		if (cfg.compilerOptions?.strict !== true) cfgProblem = "strict is not enabled";
		else if (cfg.compilerOptions?.noCheck === true) cfgProblem = "noCheck is enabled";
		else if (missing.length) cfgProblem = `not type-checked: ${missing.join(", ")}`;
	}
	const tsc = cfgProblem ? { code: 1, out: cfgProblem } : run(process.execPath, [TSC, "-p", tsconfig, "--noEmit"]);
	record(`${ws}: typecheck (strict, every file)`, tsc.code === 0 ? "pass" : "fail", tsc.code === 0 ? "" : tail(tsc.out));

	const lint = biomeOk ? run(process.execPath, [BIOME, "check", ws]) : { code: 1, out: "biome missing" };
	record(`${ws}: lint + format`, lint.code === 0 ? "pass" : "fail", lint.code === 0 ? "" : tail(lint.out, 25));

	const outDir = path.join(OUT_DIR, ws.replace(/[\\/]/g, "_"));
	fs.rmSync(outDir, { recursive: true, force: true });
	fs.mkdirSync(outDir, { recursive: true });
	const junit = path.join(outDir, "junit.xml");
	const tests = run(
		"bun",
		["test", "--coverage", "--coverage-reporter=lcov", `--coverage-dir=${outDir}`, "--reporter=junit", `--reporter-outfile=${junit}`],
		dir,
		{ CI: "true" },
	);
	record(`${ws}: tests`, tests.code === 0 ? "pass" : "fail", tests.code === 0 ? "" : tail(tests.out, 30));
	testOutputs.push({ ws, junit, lcov: path.join(outDir, "lcov.info") });
}

/** Python workspace (uv): judge-owned flags so project config cannot weaken lint, types or collection. */
const RUFF_RULES = "E,F,W,I,B,UP,S,PT";
const RUFF_TEST_IGNORES = ["S101", "S105", "S106"].flatMap((code) => ["--per-file-ignores", `tests/*:${code}`]);
const collectedFloor = new Map();
function checkPyWorkspace(ws) {
	const dir = path.join(ROOT, ws);
	if (!fs.existsSync(path.join(dir, "uv.lock"))) return record(`${ws}: uv.lock`, "fail", "missing lockfile");
	const uv = (args, env = {}) => run("uv", ["run", "--frozen", ...args], dir, env);
	const lint = uv(["ruff", "check", "--isolated", "--select", RUFF_RULES, ...RUFF_TEST_IGNORES, "src", "tests"]);
	const fmt = uv(["ruff", "format", "--check", "--isolated", "src", "tests"]);
	record(`${ws}: lint + format (ruff, isolated)`, lint.code === 0 && fmt.code === 0 ? "pass" : "fail", tail(`${lint.code ? lint.out : ""}${fmt.code ? fmt.out : ""}`, 25));
	const types = uv(["mypy", "--strict", "--config-file", "", "src", "tests"], { MYPYPATH: path.join(dir, "src") });
	record(`${ws}: typecheck (mypy --strict, no config)`, types.code === 0 ? "pass" : "fail", types.code === 0 ? "" : tail(types.out));

	const outDir = path.join(OUT_DIR, ws.replace(/[\\/]/g, "_"));
	fs.rmSync(outDir, { recursive: true, force: true });
	fs.mkdirSync(outDir, { recursive: true });
	const junit = path.join(outDir, "junit.xml");
	const lcov = path.join(outDir, "lcov.info");
	const tests = uv(
		["pytest", "-p", "judge_pytest_plugin", "-o", "addopts=", "-o", "junit_family=xunit1", "-o", "enable_assertion_pass_hook=true",
			"-o", "python_files=test_*.py", "-o", "python_functions=test_*", "-o", "python_classes=Test*",
			`--junitxml=${junit}`, "--cov=src", `--cov-report=lcov:${lcov}`, "-q", "tests"],
		{ CI: "true", PYTHONPATH: path.join(ROOT, "scripts"), PYTHONPYCACHEPREFIX: fs.mkdtempSync(path.join(os.tmpdir(), "align-pyc-")) },
	);
	record(`${ws}: tests`, tests.code === 0 ? "pass" : "fail", tests.code === 0 ? "" : tail(tests.out, 30));
	// Every `def test_` written must be collected: catches deselection by conftest hooks or config.
	const defined = visibleFiles
		.filter((f) => f.startsWith(`${ws}/tests/`) && /(^|\/)test_[^/]+\.py$/.test(f))
		.reduce((n, f) => n + (fs.readFileSync(path.join(ROOT, f), "utf8").match(/^\s*(async\s+)?def test_/gm) ?? []).length, 0);
	collectedFloor.set(ws, defined);
	testOutputs.push({ ws, junit, lcov });
}

for (const ws of slice.workspaces) {
	const dir = path.join(ROOT, ws);
	if (!fs.existsSync(dir)) record(`${ws}: exists`, "fail", "workspace directory missing");
	else if (fs.existsSync(path.join(dir, "pyproject.toml"))) checkPyWorkspace(ws);
	else if (!fs.existsSync(path.join(dir, "tsconfig.json"))) record(`${ws}: tsconfig.json`, "fail", "missing");
	else checkTsWorkspace(ws);
}

// ---------------------------------------------------------------- traceability (executed, asserting, passing tests)
const decode = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
function parseJunit(file) {
	if (!fs.existsSync(file)) return { cases: [], suiteProblems: ["junit report missing"] };
	const xml = fs.readFileSync(file, "utf8");
	const suiteProblems = [];
	for (const m of xml.matchAll(/<testsuites?\b([^>]*)>/g)) {
		const n = (a) => Number((m[1].match(new RegExp(`\\b${a}="(\\d+)"`)) || [])[1] ?? 0);
		if (n("failures") || n("errors")) suiteProblems.push("failures/errors reported");
		if (n("skipped")) suiteProblems.push(`${n("skipped")} skipped`);
	}
	const cases = [];
	for (const m of xml.matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
		const attr = (a) => decode((m[1].match(new RegExp(`\\b${a}="([^"]*)"`)) || [])[1] ?? "");
		const body = m[3] ?? "";
		const status = /<(failure|error)\b/.test(body) ? "failed" : /<skipped\b/.test(body) ? "skipped" : "passed";
		// bun reports an `assertions` attribute; pytest reports it via the judge plugin's JUnit property.
		const prop = (body.match(/<property name="assertions" value="(\d+)"/) || [])[1];
		cases.push({ name: attr("name"), file: posix(attr("file")), assertions: Number(attr("assertions") || prop || 0), status });
	}
	return { cases, suiteProblems: [...new Set(suiteProblems)] };
}

const inScope = testOutputs.filter((o) => slice.testPaths.some((p) => o.ws === p || o.ws.startsWith(`${p}/`)));
const parsed = inScope.map((o) => ({ ws: o.ws, ...parseJunit(o.junit) }));
const cases = parsed.flatMap((p) => p.cases.map((c) => ({ ...c, file: `${p.ws}/${c.file}` })));
const suiteProblems = parsed.flatMap((p) => p.suiteProblems.map((s) => `${p.ws}: ${s}`));
const visible = new Set(visibleFiles);
const counted = cases.filter((c) => c.status === "passed" && c.assertions > 0 && visible.has(c.file));
const noAssert = cases.filter((c) => c.status === "passed" && c.assertions === 0).map((c) => c.name);
const underCollected = parsed
	.filter((p) => (collectedFloor.get(p.ws) ?? 0) > p.cases.length)
	.map((p) => `${p.ws}: ${p.cases.length} collected < ${collectedFloor.get(p.ws)} test functions defined`);
record(
	"test inventory: all collected, none skipped, none without assertions",
	cases.length > 0 && !suiteProblems.length && !noAssert.length && !underCollected.length ? "pass" : "fail",
	[`${cases.length} tests, ${counted.length} counted`, ...suiteProblems, ...underCollected, ...noAssert.map((n) => `no assertions: ${n}`)].join("\n"),
);
// IDs are written "AT-01" in TypeScript titles and "AT_01" in Python test function names.
const idPattern = (id) => new RegExp(`(?<![A-Za-z0-9])${id.replace("-", "[-_]")}(?![0-9])`);
const ANY_ID = /(?<![A-Za-z0-9])(?:AT|FR|D|G)[-_]\d{2}(?![0-9])/g;
const overTagged = counted.filter((c) => (c.name.match(ANY_ID) ?? []).length > MAX_IDS_PER_TEST).map((c) => c.name);
record(`at most ${MAX_IDS_PER_TEST} requirement IDs per test title`, overTagged.length ? "fail" : "pass", overTagged.join("\n"));
const missing = slice.require.filter((id) => !counted.some((c) => idPattern(id).test(c.name)));
record(
	`requirement trace (${slice.require.length - missing.length}/${slice.require.length})`,
	gate(missing.length === 0),
	missing.length ? `not covered by an executed, asserting, passing test: ${missing.join(", ")}` : "",
);

// ---------------------------------------------------------------- coverage over every source file under src/
if (typeof slice.minLineCoverage === "number") {
	const lcovByFile = new Map();
	for (const o of inScope) {
		if (!fs.existsSync(o.lcov)) continue;
		for (const rec of fs.readFileSync(o.lcov, "utf8").split("end_of_record")) {
			const sf = (rec.match(/^SF:(.*)$/m) || [])[1];
			if (!sf) continue;
			const rel = posix(path.relative(ROOT, path.resolve(path.join(ROOT, o.ws), sf.trim())));
			lcovByFile.set(rel, { lf: Number((rec.match(/^LF:(\d+)$/m) || [])[1] ?? 0), lh: Number((rec.match(/^LH:(\d+)$/m) || [])[1] ?? 0) });
		}
	}
	let lf = 0;
	let lh = 0;
	const unloaded = [];
	const sources = visibleFiles.filter((f) => slice.testPaths.some((p) => f.startsWith(`${p}/src/`)) && /\.([cm]?[jt]sx?|py)$/.test(f) && !TEST_FILE.test(f));
	for (const f of sources) {
		const hit = lcovByFile.get(f);
		if (hit) {
			lf += hit.lf;
			lh += hit.lh;
			continue;
		}
		// Never loaded by any test: count its code lines as uncovered (re-export-only files are exempt).
		const code = fs.readFileSync(path.join(ROOT, f), "utf8").split(/\r?\n/).filter((l) => l.trim() && !/^\s*(\/\/|\/?\*|export\s+(type\s+)?\*|export\s+type\s*\{|[\]})];?\s*$)/.test(l));
		const onlyReExports = code.every((l) => /^\s*(export\s+(type\s+)?\{|export\s+\*|import\s|[A-Za-z_$][\w$]*,?\s*$|\}\s*from)/.test(l));
		if (onlyReExports) continue;
		lf += code.length;
		unloaded.push(f);
	}
	const ratio = lf === 0 ? 0 : lh / lf;
	record(
		`line coverage >= ${slice.minLineCoverage * 100}% over all src files`,
		gate(ratio >= slice.minLineCoverage),
		[`${(ratio * 100).toFixed(1)}% (${lh}/${lf} lines)`, ...unloaded.map((f) => `never loaded by a test: ${f}`)].join("\n"),
	);
}

if (slice.e2e || slice.a11y) record("e2e / a11y", "fail", "e2e and axe support are not implemented in the judge yet");

// ---------------------------------------------------------------- verdict
const icon = { pass: "PASS", fail: "FAIL", pending: "PEND" };
const head = git("rev-parse", "--short", "HEAD").out.trim();
const dirty = lines(git("status", "--porcelain").out).length > 0;
console.log(`\nALIGN judge: slice ${slice.id} (${slice.name})${iterationMode ? " [iteration mode]" : ""} @ ${head}${dirty ? " +uncommitted" : ""}\n`);
for (const r of results) {
	console.log(`  [${icon[r.status]}] ${r.check}`);
	if (r.detail) for (const line of r.detail.split("\n")) console.log(`         ${line}`);
}
const failed = results.filter((r) => r.status === "fail").length;
const pending = results.filter((r) => r.status === "pending").length;
const code = failed ? 1 : pending ? 3 : 0;
const verdict = failed ? "FAIL" : pending ? "ITERATION PASS (pending items remain)" : "SLICE PASS";
fs.writeFileSync(path.join(OUT_DIR, `slice-${slice.id}.json`), JSON.stringify({ slice: slice.id, head, dirty, iterationMode, code, results }, null, 2));
console.log(`\n  RESULT: ${verdict}  (${failed} failed, ${pending} pending, exit ${code})\n`);
process.exit(code);
