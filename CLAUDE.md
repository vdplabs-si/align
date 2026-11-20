# CLAUDE.md

@AGENTS.md

## Claude Code specifics

- **Package manager:** bun, pinned in `.claude/package-manager.json` and `package.json#packageManager`. Use `bun` and `bunx`
  in commands. Use `npm` or `npx` only to check npm compatibility.
- **Read the PRD as Markdown** (`docs/PRD.md`), not the `.docx`. To see a screen, Read its PNG in `docs/wireframes/`
  (for example `docs/wireframes/W12-doorstep.png`) before building or reviewing that UI.
- **Windows and Git Bash, in a OneDrive path with spaces.** Quote every path and use POSIX shell syntax.
  `bun`, `node`, `uv` and `git` are on PATH.
- **Sandbox only.** Never call live payment or courier APIs, never set `PAYMENTS_LIVE_ENABLED` or `COURIER_LIVE_ENABLED`
  to true, and never create real provider credentials.
- **Rule conflicts.** If a request conflicts with a non-negotiable rule in AGENTS.md, say which rule and ask before implementing.
- **Review agents (if installed).** Use `security-reviewer` for anything touching money states, auth, webhooks,
  inspection sessions or AI prompts and outputs. Use `tdd-guide` when starting a domain slice. Use `typescript-reviewer` or
  `python-reviewer` after code changes.
