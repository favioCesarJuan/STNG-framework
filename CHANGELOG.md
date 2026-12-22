# Changelog: STNG-Framework

All notable changes to this project will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [2.7.0] - 2026-12-22

### Added
- **Post-Edit CSS Cross-Browser Support Hook (`.agents/hooks/post-edit-css-support.js`, `when: "web-css"`)**: Incrementally audits modified web CSS/SCSS/Astro/Vue/Svelte files against a compact Can I Use + Baseline index (`~/.cache/css-crossbrowser-caniuse/css-index.json`) using 3-level state memory (O(1) `stat` + `SHA-256` + prefilter regex) in `.agents/.cache/css-support-state.json`. Automatically runs a one-time baseline scan if no state cache exists yet and tracks `resolved`/`added` findings across edits.
- **Canonical Skill (`.agents/skills/css-crossbrowser-caniuse/`)**: Bundles `SKILL.md`, `references/progressive-enhancement-patterns.md`, and zero-dependency `scripts/check-css-support.mjs` (`>= 95%` global + 5 core browsers policy).

---

## [2.6.0] - 2026-12-05

### Added
- **SHA-256 Update Integrity Verification (`.agents/hooks/runtime/update-verifier.js`, `scripts/generate-integrity-manifest.js`)**: Computes and verifies SHA-256 checksums for all `.agents/` governance assets via `.agents/integrity-manifest.json`, with `pinnedTag` support in `.agents/framework-lock.json`.
- **Core Runtime vs. Opt-In Policy Packs**: Default profiles (`minimal`, `node-backend`, `polyglot`) run the Core Runtime only; `ui-style`, `legal-advisory` (static heuristics, not legal certification), and `mobile-store` are opt-in via `packs` in `.agents/policy.json` or `--packs` in `stng init`.
- **Zero Self-Warnings Enforcement (`scripts/self-audit.js`, `pnpm run self:audit`)**: Enforces 0 errors and 0 KISS/policy warnings across all 34 STNG runtime files; refactored `bin/stng.js` (`bin/lib/*`), `monorepo-cascade-scope.js` (`runtime/workspace-discovery.js`), `pre-commit-style-guard.js` (`runtime/style-slop-rules.js`), `post-edit-policy-check.js` (`runtime/kiss-analyzer.js`), and `app-store-compliance-guard.js` (`runtime/app-store-rules.js`).
- **Live CLI Verification Harness (`scripts/verify-live-cli.sh`)**: Checks installed `claude`/`gemini`/`cursor` binaries and validates strict JSON `stdout` contracts across all 5 adapters.

### Changed
- **Official Provider Hook Contracts (`runtime/adapters.js`, `runtime/adapter-config-generator.js`)**: Aligned Claude Code (`exit 0` + `hookSpecificOutput.permissionDecision` / `PostToolUse` `{ decision: "block" }`), Gemini CLI (`exit 0` pure JSON `stdout` + `matcher: "startup"`), and Cursor (`failClosed: true`, snake_case `user_message`/`agent_message`, side-effect `afterFileEdit`).
- **Safe Update Default**: Changed `AUTO_UPDATE_MODE` default from `auto` to `notify` so updates never overwrite target repos silently unless explicitly opted in.
- **Verified Model Reference Catalog (`config/models.config.json`, `config/providers.json`)**: Updated to verified Dec 2026 IDs (`gemini-4-carbon`, `gemini-3.8-flash`, `claude-sonnet-5-5`, `claude-haiku-5-5`, `gpt-6.2-sol`, `gpt-6-luna`).

---

## [2.5.0] - 2026-12-04

### Added
- **Unified Hook Runtime & Multi-Provider Adapters (`.agents/hooks/runtime/`)**: Added `event-schema.js`, `adapters.js` (`claude`, `gemini`, `cursor`, `antigravity`, `generic`), `dispatcher.js`, and `adapter-config-generator.js` (`.claude/settings.json`, `.gemini/settings.json`, `.cursor/hooks.json`), plus `stng hook` and `stng adapters` CLI commands.
- **Real Security Hardening & Threat Model (`docs/THREAT_MODEL.md`)**: Added `shell-analyzer.js` POSIX lexer, `resolveRealTargetPath` symlink/dangling-symlink detection, `workspaceBoundary` enforcement, governance anti-tampering protection, unified fail-closed stdin handling across all `preToolUse` hooks, and `test/adversarial-security.test.js`.
- **Adaptive Node.js Runtime Policy (`runtime/node-cve-baseline.js`)**: Unified CVE baseline checking with project version detection (`.nvmrc`, `.node-version`, `.tool-versions`, `engines.node`, `Dockerfile`) — flexible for patched existing projects while recommending/enforcing latest stable LTS (`24.x`) on greenfield projects.
- **Adaptive Policy Engine & Profiles (`runtime/policy-loader.js`)**: Added `.agents/policy.json` with 7 built-in profiles (`minimal`, `node-backend`, `web-css-modules`, `web-tailwind`, `mobile-expo`, `strict-enterprise`, `polyglot`), glob exclusions, and audited inline suppressions (`stng-disable-next-line`).
- **Monorepo Cascade Scope v2**: Added `pnpm-workspace.yaml` & `package.json#workspaces` discovery, `tsconfig.json` project references, `customEdges`, longest-prefix matching for nested workspaces, root global config blast-radius propagation, `calculateCascadeReport`, and full CLI (`stng cascade`).
- **Actionable Observability (`audit_log.jsonl`)**: Added O(1) atomic append-only JSONL ledger, automatic dispatcher telemetry, `stng audit-stats` filtering/latency/rule/adapter breakdowns (`--since`, `--json`, `--by-rule`, `--by-adapter`, `--export=md|csv`), and `stng audit-fp` false-positive tracking.
- **E2E Session Tests & Automated Docs Governance**: Added `test/integration-sessions.test.js`, `scripts/verify-docs.js` (`pnpm run docs:verify`), and `docs/COMPATIBILITY_MATRIX.md`.

### Fixed
- **Static Policy False Positives**: Fixed greedy `/s` regex in `NO_CONTINUOUS_POLLING`, restricted `KISS_EXCESSIVE_PARAMS` to function definitions only, added RegExp literal handling in `stripCommentsAndStrings`, skipped brace-nesting on `.py` files, and calibrated `pre-commit-style-guard.js` comment stripping and subjective signal severities.
- **Contract & Portability Parity**: Restored self-contained `@typedef`s in `app-store-compliance-guard.js`, standardized `fileURLToPath(import.meta.url)` across all hooks/scripts, synced `index.js` <-> `types/index.d.ts`, and pruned `UI_ONLY_HOOKS` on non-UI `stng init`.

---

## [2.4.0] - 2026-12-04

### Added
- **Anti-AI-Slop Landing & UI Directive (20 Prohibited Signals)**: Extended `.agents/rules/strict-styling-governance.md` and `.agents/skills/design-system-and-ui/SKILL.md` with the 20 Anti-AI-Slop landing & UI prohibitions without conflicting with existing 60-30-10 rules.
- **Conditional Pre-Commit Style Guard (`.agents/hooks/pre-commit-style-guard.js`)**: Registered under `hooks.json` (`when: "ui"`), `scripts/pre-commit.sh`, `.agents/git-hooks/pre-commit`, and `session-auto-update.js` / `framework-updater.js` to verify every staged style/UI change before committing on UI/UX projects (zero exceptions).
- **v2.4.0 Governance Suite**: Added `app-store-compliance-guard.js`, `git-commit-guard.js`, `post-edit-legal-check.js`, and `session-auto-update.js`.

---

## [2.1.0] - 2026-11-20

### Added
- **Zero-Build TypeScript Verification (`tsconfig.json`, `types/index.d.ts`, JSDoc `strict: true`)**: Added strict `tsc --noEmit` static checking (`checkJs: true`, `allowJs: true`) across all 14 JS modules while keeping `.agents/hooks/*.js` JSDoc self-contained and maintaining `0` external runtime dependencies.
- **CI & Pre-Commit Integration**: Added a dedicated `typecheck` job in `.github/workflows/ci.yml` and conditional `tsc --noEmit` checking in `scripts/pre-commit.sh`.

### Fixed
- **Consulted Updater Hardening (`scripts/framework-updater.js`, `bin/stng.js`)**: Excluded `node_modules/`, `.git/`, and `.agents.backup.*` during local quarantine staging, stripped shell `#` comment lines in Gate 1 scans to prevent false positives on documentation comments, added `--source=` forwarding in `bin/stng.js`, and added optional target directory support for direct CLI runs.

---

## [2.0.0] - 2026-11-19

### Added
- **Public-Domain Dual Themes + Private Local Theme Loader (`.agents/hooks/theme-loader.js`)**: Standardized `standard` (corporate technical), `naval` (public-domain Bridge / Lower Deck / Sim Deck), and `local` (`AGENT_THEME=local` / `--theme=local` loading untracked local JSON overrides outside Git).
- **Zero-Context Cold Review & SDD Workflow**: Added stateless Lower-Deck 3-gate Cold Review (`Paraphraser`, `Critic`, `Verifier`), `templates/spec.md`, and `SPEC_AUDIT_EVENTS` in `.agents/hooks/audit-log-writer.js`.
- **KISS Simplicity Protocol & Heuristics**: Added `evaluateKissHeuristics` (`KISS_DEEP_NESTING`, `KISS_EXCESSIVE_PARAMS`, `KISS_LONG_FUNCTION`, `KISS_EXCESSIVE_FILE_LENGTH`, `KISS_SWALLOWED_ERROR`) to `.agents/hooks/post-edit-policy-check.js` and `.agents/rules/kiss-simplicity-protocol.md`.
- **Hardened CLI & Guards**: Added `scan-skill`, `cve-check`, and `theme` subcommands to `bin/stng.js`; replaced shell interpolations with `execFileSync`; added path traversal checks and `strict`/`fast-track` rigidity modes to `pre-tool-shell-guard.js`.

---

## [1.2.1] - 2026-10-29

### Added
- **Semgrep Static AST Guardrails**: Added `.semgrep.yml` enforcing clean architecture rules (banning continuous `setInterval` polling, enforcing `node:` imports, blocking unsafe `child_process.exec` and credential leaks).
- **Node.js Runtime CVE Auditor (`scripts/node-runtime-cve-check.js`)**: Deterministic host runtime vulnerability scanner checking Node.js LTS CVE baselines offline.
- **Skill Security Scanner**: Multi-stage skill security auditing in `scripts/install-skill.sh` and `.agents/hooks/skill-security-scanner.js` (with optional NVIDIA SkillSpector CLI integration).
- **Pre-Commit & CI Automation**: Integrated Semgrep AST analysis and Node.js runtime CVE validation into `scripts/pre-commit.sh` and `.github/workflows/ci.yml`.

---

## [1.2.0] - 2026-10-07

### Added
- **Repository Security Hardening**: Documented coordinated vulnerability disclosure in `SECURITY.md` and added static analysis workflows.
- **Universal Operating Manual (`MANUAL.md`)**: Master operational guide for human developers and supported AI tools.
- **Cross-Platform AI Bridges**: Generated instruction contracts for Anthropic Claude (`CLAUDE.md`), Cursor IDE (`.cursorrules`), Windsurf (`.windsurfrules`), GitHub Copilot (`.copilot-instructions.md`), and local models (`rules.md`).
- **Unified STNG CLI (`bin/stng.js`)**: Introduced `stng init` configuring hooks, models, and bridges in a single step with zero external dependencies.

---

## [1.1.0] - 2026-10-02

### Added
- **Native Automated Test Suite (`node:test`)**: Zero-dependency test suite in `test/hooks.test.js`.
- **Continuous Integration (CI)**: GitHub Actions workflow (`.github/workflows/ci.yml`) validating Node.js 18, 20, and 22.
- **Multi-Model Provider Matrix**: Expanded `config/models.config.json` and `config/providers.json` with profiles for Gemini, Claude, OpenAI, DeepSeek, and Local Ollama / vLLM.
- **Adaptive Style Governance**: Enhanced `post-edit-policy-check.js` to support `ALLOW_TAILWIND=true`.
- **Recommended Package Manager**: Recommended `pnpm` in `package.json` and `install.sh`.

---

## [1.0.0] - 2026-09-29

### Added
- **Initial Governance Engine**: Multi-agent role taxonomy with 9 specialized roles across orchestration, logic, architecture, security, UX, quality, test execution, and adversarial meta-review.
- **Deterministic Hooks**: `pre-tool-shell-guard.js`, `post-edit-policy-check.js`, `edit-circuit-breaker.js`, `audit-log-writer.js`, `skill-security-scanner.js`, and `monorepo-cascade-scope.js`.
- **Token Economics & Canonical Skills**: Consolidated skill domains in `.agents/skills/` and English reasoning core protocol.
