# Deterministic Model Hooks Guide

## 1. Overview
In modern AI agent runtimes, **Model Hooks** are executable zero-dependency scripts triggered at critical lifecycle boundaries. Rather than relying solely on markdown suggestions, hooks enforce security, auditability, KISS simplicity, and policy compliance programmatically.

---

## 2. Configured Hooks & Utilities (`.agents/hooks/`)

### `session-auto-update.js` (`sessionStart`)
- **When**: Fires once on session start (Antigravity `SessionStart` stdin/stdout JSON contract or CLI Step 0 `node .agents/hooks/session-auto-update.js`).
- **Behavior**:
  - Skips automatically on self-repos (`iss-enterprise` / `stng-framework`), when `AUTO_UPDATE=false`, or during the 6-hour cooldown (`.agents/.update_check_state.json`, bypassed with `--force`).
  - Resolves source local-first (`--source` -> `FRAMEWORK_UPDATE_SOURCE` -> `framework-lock.json` -> sibling repo -> upstream GitHub with 10s offline-safe timeout).
  - When a newer version or missing canonical hook is detected, stages upstream in `os.tmpdir()`, runs the Quadruple Security Gate, backs up `.agents/`, smart-merges `hooks.json` (preserving custom hooks and non-STNG schemas), updates `framework-lock.json`, verifies hooks via `--test`, and rolls back atomically on failure.

### `theme-loader.js` (Shared Theme & Zone Resolver)
- Resolves `standard` (`[SECURITY GUARD]`, `Simulation Sandbox`), public-domain `naval` (`[SECURITY OFFICER]`, `Bridge`, `Lower Deck`, `Sim Deck`, `Mission YYYY.DDD`), or untracked `local` theme overrides (`AGENT_THEME=local` / `AGENT_THEME_FILE`).
- Local lookup chain:
  1. `AGENT_THEME_FILE` (env or `.agents/.env`)
  2. `<projectRoot>/.agents/theme.local.json`
  3. `<projectRoot>/.agent-theme.local.json` (plus up to 3 ancestor workspace directories)
  4. `~/.config/agent-governance/theme.local.json`

### `pre-tool-shell-guard.js` (`preToolUse`)
- **When**: Fires before shell commands (`run_command`, `bash`, `execute_command`) or file edits (`write_to_file`, `write_file`, `edit_file`, `patch_file`, `replace_file_content`, `multi_replace_file_content`).
- **Input**: `{ tool: string, args: object }` (malformed JSON fails closed with exit code 1).
- **Output**: `{ continue: boolean, reason?: string, warning?: string }`.
- **Behavior**: Normalizes paths against traversal (`/tmp/../etc/shadow`) and evaluates commands across `SHIELD_RIGIDITY` modes:
  - `standard`: Blocks destructive commands (`rm -rf /`, `rm -fr /`, `curl | bash`, `chmod 777`, `DROP DATABASE`, protected system paths).
  - `strict`: Adds blocks on `git push --force` / `--force-with-lease` and `git reset --hard`.
  - `fast-track`: Downgrades blocks to advisory `warning` responses.

### `edit-circuit-breaker.js` (`preToolUse`)
- **When**: Fires before file edit tools.
- **Behavior**: Tracks per-file modification frequency within a 10-minute sliding window in `.agents/.circuit_state.json` and halts runaway edit loops (>5 edits).

### `post-edit-policy-check.js` (`postInvocation`)
- **When**: Fires after an agent generates or edits code.
- **Behavior**:
  - Strips comments and string/template literals before code-pattern analysis; exempts CLI/script directories from `NO_RAW_CONSOLE_LOG_PRODUCTION`.
  - Flags `NO_CONTINUOUS_POLLING` (`setInterval` HTTP loops, `ERROR`), `NO_TAILWIND_IMPORT` (`ERROR` unless `ALLOW_TAILWIND=true`), and `NO_RAW_CONSOLE_LOG_PRODUCTION` (`WARNING`). Under `SHIELD_RIGIDITY=fast-track`, `ERROR` severity downgrades to `WARNING`.
  - Runs `evaluateKissHeuristics` (`WARNING`s): `KISS_EXCESSIVE_FILE_LENGTH` (`>400` non-empty lines), `KISS_DEEP_NESTING` (`>4`), `KISS_EXCESSIVE_PARAMS` (`>5`), `KISS_LONG_FUNCTION` (`>80` lines), and `KISS_SWALLOWED_ERROR` (undocumented empty `catch {}`).

### `post-edit-css-support.js` (`postInvocation`, `when: "web-css"`)
Incrementally audits modified web CSS/SCSS/Astro/Vue/Svelte files against Can I Use + WebStatus Baseline (`>= 95%` global + Chrome, Edge, Safari, iOS Safari, Firefox) with O(1) `stat` + `SHA-256` memory in `.agents/.cache/css-support-state.json`. Runs an automatic baseline scan on first run, flags `@supports not` antipatterns, and reports resolved/added findings.

### `post-edit-legal-check.js` (`postInvocation`)
- **When**: Fires after an agent generates or edits code, markup, or stylesheets, and during `pre-commit` / `stng legal`.
- **Behavior**:
  - Flags `LEGAL_EXTERNAL_GOOGLE_FONTS` (`ERROR` unless `ALLOW_EXTERNAL_FONTS=true` or `fast-track`, GDPR self-hosted fonts enforcement).
  - Flags `LEGAL_COPPA_AGE_GATE_MISSING` (registration endpoints/forms lacking age/DOB check), `LEGAL_EMAIL_UNSUBSCRIBE_MISSING` (email dispatch lacking unsubscribe / `@legal-transactional-only`), `LEGAL_USER_UPLOAD_DMCA_NOTICE` (user uploads lacking DMCA notice / `@legal-internal-upload`), and `LEGAL_SENSITIVE_PII_HEALTH_GUARD` (unmasked PII/health logs or `localStorage`). Under `SHIELD_RIGIDITY=strict`, `WARNING`s upgrade to `ERROR`.
  - Exposes `auditProjectLegalCompliance(rootDir)` (`--audit [dir]`) to detect app surfaces and check `/privacy`/`/terms` and DMCA policy coverage.

### `audit-log-writer.js` (`postInvocation`)
- **When**: Fires upon completing milestones or SDD Cold Review checkpoints (`SPEC_AUDIT_EVENTS`: `spec_drafted`, `cold_review_abort`, `cold_review_pass`, `spec_approved`).
- **Behavior**: Appends structured JSON (`specMeta`, `missionClock`) to `.agents/audit_log.json` and Markdown transcripts to `.agents/audit_log.md`.

### `skill-security-scanner.js` (`preSkillInvocation`)
- **When**: Fires when auditing, installing, or invoking skills.
- **Behavior**: Inspects skill files for prompt injection overrides, credential harvesting, guardrail bypasses, and C2 exfiltration (`SUSPICIOUS_PATTERNS`), delegating to optional `skillspector` CLI when available (`>= 85` score threshold).

### `monorepo-cascade-scope.js`
- **Behavior**: Discovers `pnpm-workspace.yaml` / `package.json#workspaces`, `tsconfig.json` project references, and `.agents/policy.json#cascade.customEdges`, resolving nested workspaces via longest-prefix match and propagating root global config blast radius (`--staged`, `--base=<ref>`, `--json`, `--turbo-filters`).

### `git-commit-guard.js` (`preToolUse`, `commit-msg`, `post-commit`)
- **Behavior**: Enforces Conventional Commits across all 11 Angular types (`feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `style`, `build`, `ci`, `chore`, `revert`), breaking changes, and anti-vague/mixed checks, and records `.agents/daily-log/YYYY-MM-DD.md`.

### `app-store-compliance-guard.js` (`preToolUse` & Audit, `when: "mobile"`)
- **Behavior**: Guards mobile App Store & Google Play submit/build commands (`eas`, `fastlane`, `xcodebuild`, `gradlew`, `flutter`, `cap`) and audits privacy manifests, account deletion, purpose strings, and readiness attestations.

### `pre-commit-style-guard.js` (`preToolUse` & `pre-commit`, `when: "ui"`)
- **Behavior**: Checks staged UI/CSS files against Strict Styling Governance and the 20 Anti-AI-Slop signals, respecting `.agents/policy.json` overrides, `SHIELD_RIGIDITY`, and `stng-disable-next-line` suppressions.

### Unified Hook Runtime (`.agents/hooks/runtime/`)
- **`dispatcher.js` / `adapters.js` / `event-schema.js` / `adapter-config-generator.js`**: Normalizes `claude`, `gemini`, `cursor`, `antigravity`, and `generic` hook events into a single fail-closed pipeline with automatic JSONL audit telemetry.
- **`shell-analyzer.js` / `policy-loader.js` / `node-cve-baseline.js`**: Provides POSIX shell lexing, adaptive `.agents/policy.json` profiles, and unified Node.js CVE/greenfield checks.
