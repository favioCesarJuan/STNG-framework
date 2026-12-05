# Provider Compatibility Matrix — STNG-Framework v2.5.0

| Platform / Runtime | Native Hook Config | `sessionStart` | `preToolUse` | `postToolUse` | `preSkillInvocation` | Git Hooks Fallback | CI Verification |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Claude Code** | `.claude/settings.json` | Native (`SessionStart`) | Native (`PreToolUse`, exit `2` + `permissionDecision: deny`) | Native (`PostToolUse`) | Via `dispatcher.js` | `.agents/git-hooks/*` | Subprocess E2E (`test/integration-sessions.test.js`) |
| **Gemini CLI** | `.gemini/settings.json` | Native (`SessionStart`) | Native (`BeforeTool`, exit `2` + `decision: deny`) | Native (`AfterTool`) | Via `dispatcher.js` | `.agents/git-hooks/*` | Subprocess E2E (`test/integration-sessions.test.js`) |
| **Cursor IDE** | `.cursor/hooks.json` | Instruction bridge (`.cursorrules`) | Native (`beforeShellExecution`, exit `2` + `permission: deny`) | Native (`afterFileEdit`) | Via `dispatcher.js` | `.agents/git-hooks/*` | Subprocess E2E (`test/integration-sessions.test.js`) |
| **Antigravity / STNG** | `.agents/hooks.json` | Native (`sessionStart`, `injectSteps`) | Native (`preToolUse`, exit `1` + `continue: false`) | Native (`postInvocation`) | Native (`preSkillInvocation`) | `.agents/git-hooks/*` | Unit + E2E (`test/hooks.test.js`) |
| **Windsurf / Copilot / Local** | Instruction bridges (`.windsurfrules`, `.copilot-instructions.md`, `rules.md`) | CLI `stng auto-update` | Git `pre-commit` / `commit-msg` | `scripts/pre-commit.sh` | `stng scan-skill` | `.agents/git-hooks/*` | Verified via `stng init` |
