# Provider Compatibility Matrix — STNG-Framework v2.6.0

> **Verification Legend:**
> - **Spec-Verified (CI)**: Verified in CI via `dispatcher.js` subprocesses against the official published hook schema (Dec 2026).
> - **Live-CLI Tested**: Requires the corresponding provider binary (`claude`, `gemini`, `cursor`) installed locally (`bash scripts/verify-live-cli.sh`).

| Platform / Runtime | Native Hook Config | `sessionStart` | `preToolUse` | `postToolUse` | Git Hooks Fallback | Spec-Verified (CI) | Live-CLI Tested |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Claude Code** | `.claude/settings.json` | `SessionStart` | `PreToolUse` (`exit 0`, `hookSpecificOutput.permissionDecision: deny`) | `PostToolUse` (`exit 0`, `{ decision: block }`) | `.agents/git-hooks/*` | Yes | Pending local binary |
| **Gemini CLI** | `.gemini/settings.json` | `SessionStart` (`matcher: "startup"`) | `BeforeTool` (`exit 0`, `{ decision: deny }`, pure JSON `stdout`) | `AfterTool` (`exit 0`, `systemMessage`) | `.agents/git-hooks/*` | Yes | Pending local binary |
| **Cursor IDE** | `.cursor/hooks.json` | `.cursorrules` bridge | `beforeShellExecution` (`failClosed: true`, `permission: deny`, snake_case messages) | `afterFileEdit` (side-effect `{}` only, `exit 0`) | `.agents/git-hooks/*` | Yes | Pending local binary |
| **Antigravity / STNG** | `.agents/hooks.json` | `sessionStart` (`injectSteps`) | `preToolUse` (`exit 1`, `continue: false`) | `postInvocation` | `.agents/git-hooks/*` | Yes | Yes |
| **Windsurf / Copilot / Local** | Instruction bridges | `stng auto-update` | Git `pre-commit` / `commit-msg` | `scripts/pre-commit.sh` | `.agents/git-hooks/*` | Yes (`stng init`) | N/A (bridge only) |
