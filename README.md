# STNG-framework (*Structured Tactical Node Governance*)

> **Deterministic Agent Governance Runtime** — Multi-provider hook adapters (Claude Code, Gemini CLI, Cursor, Antigravity), POSIX shell & symlink/realpath guards, edit circuit-breaker, adaptive `.agents/policy.json` profiles, post-edit policy/legal/KISS checks, SDD Zero-Context Cold Review (`Lower Deck`), append-only JSONL observability ledger, skill security scanner, and monorepo workspace cascade scoping. Zero external runtime dependencies (`Node.js >= 18.0.0` stdlib only).

For interactive project discovery, multi-stack scaffolding, heterogeneous model fleet orchestration, and governance drift auditing (`iss doctor`), use the companion CLI repository: **ISS-Enterprise** (*Intelligent Stack Scaffolding for Enterprise*).

---

## 30-Second Quickstart Demo (Simulation Sandbox)

Run the reproducible demo in under 1 second with zero external dependencies:

```bash
node examples/quickstart-demo.js
# Public-domain Naval Command theme (Bridge / Lower Deck / Sim Deck):
node examples/quickstart-demo.js --theme=naval
# Private local theme resolved dynamically from untracked JSON outside Git:
node examples/quickstart-demo.js --theme=local
```

Run the full native unit test suite (and optional static TypeScript check):

```bash
node --test
pnpm run typecheck   # Strict tsc --noEmit verification via JSDoc + types/index.d.ts
```

---

## Architecture: Bridge vs. Lower Deck vs. Simulation Sandbox

- **Bridge (`BRIDGE`)**: Long-context governance roles (`Human / Product Owner`, `Lead AI Orchestrator`, `Systems & Logic Analyst`, `Architecture Lead`, `Security Guardrail`, `UX & Comms`, `Quality & Health Auditor`).
- **Lower Deck (`LOWER_DECK`)**: Stateless zero-context ephemeral subagents preventing confirmation bias and main-context bloat:
  - **Lower-Deck Evaluator (`meta-critic-evaluator`)**: 3-gate Zero-Context Cold Review pipeline (`Paraphraser` -> `Critic` -> `Verifier`) against SDD specs (`templates/spec.md`).
  - **Lower-Deck Runner (`test-automation-runner`)**: Fast-economy unit test, linter, and dry-run verification runner.
- **Simulation Sandbox (`simBay`)**: Isolated execution zone (`Simulation Sandbox` in `standard`, `Sim Deck` in `naval`, or custom local label under `--theme=local`) used for demos, `--dry-run`, and hook `--test` self-tests.

---

## Implemented Architecture & Modules

| Module | Path | Purpose |
| :--- | :--- | :--- |
| Unified Hook Runtime & Adapters | `.agents/hooks/runtime/` | `event-schema.js`, `adapters.js` (`claude`, `gemini`, `cursor`, `antigravity`, `generic`), `dispatcher.js`, `adapter-config-generator.js`, `shell-analyzer.js`, `policy-loader.js`, `update-verifier.js`, `node-cve-baseline.js`. |
| Session Auto-Update | `.agents/hooks/session-auto-update.js` | Checks for pending governance updates on `sessionStart` (`AUTO_UPDATE_MODE=notify` by default), supports `pinnedTag`, and verifies `.agents/integrity-manifest.json` (SHA-256) before any update with atomic rollback. |
| Theme Loader | `.agents/hooks/theme-loader.js` | Resolves `standard`, `naval`, or untracked `local` themes, deck zones (`Bridge` / `Lower Deck` / `Sim Deck`), hook labels, and Mission Clock formatting. |
| Pre-Tool Shell & Path Guard | `.agents/hooks/pre-tool-shell-guard.js` | POSIX shell lexer + symlink/realpath resolution blocking obfuscated destructive commands, workspace escapes, and governance self-tampering. Supports `SHIELD_RIGIDITY=standard \| strict \| fast-track`. |
| Edit Circuit Breaker | `.agents/hooks/edit-circuit-breaker.js` | Halts execution if the same file is edited beyond threshold within sliding window (`preToolUse`). |
| Git Commit Guard | `.agents/hooks/git-commit-guard.js` | Enforces Conventional Commits (11 Angular types, breaking changes, anti-vague/mixed checks) and writes `.agents/daily-log/YYYY-MM-DD.md`. |
| App Store Compliance Guard | `.agents/hooks/app-store-compliance-guard.js` | Guards mobile App Store & Google Play submit commands and audits privacy manifests, account deletion, permissions, and readiness (`when: "mobile"`). |
| Pre-Commit Style Guard | `.agents/hooks/pre-commit-style-guard.js` | Verifies UI/style changes against Strict Styling Governance and 20 Anti-AI-Slop signals (`when: "ui"`), respecting `.agents/policy.json` and inline suppressions. |
| Post-Edit Policy & KISS Check | `.agents/hooks/post-edit-policy-check.js` | Strips comments/strings/RegExps, exempts CLI `console.log`, flags bounded `setInterval` HTTP polling, disallowed Tailwind, secret env leaks, and KISS heuristics. |
| Post-Edit Legal Check | `.agents/hooks/post-edit-legal-check.js` | Checks GDPR self-hosted fonts, COPPA age gates, CAN-SPAM unsubscribe, DMCA upload notices, and sensitive PII/health logs. |
| Post-Edit CSS Support | `.agents/hooks/post-edit-css-support.js` | Incrementally audits web CSS against Can I Use + Baseline (`>= 95%` + 5 core browsers) with `stat`/`SHA-256` memory (`when: "web-css"`). |
| Audit Log Writer | `.agents/hooks/audit-log-writer.js` | Appends O(1) atomic JSONL records (`.agents/audit_log.jsonl`), legacy JSON, and Markdown transcripts with latency, rule, adapter, and false-positive tracking. |
| Zero-Context Cold Review | `.agents/skills/adversarial-meta-review/SKILL.md` | Stateless **Lower-Deck** 3-gate Pass/Abort rubric (`references/cold-review-rubric.md`) and SDD `templates/spec.md` for Vital Logic changes. |
| KISS Simplicity Protocol | `.agents/rules/kiss-simplicity-protocol.md` | Operational simplicity guidelines pairing cleanly with `.agents/skills/code-health-and-minimalism/SKILL.md`. |
| Skill Security Scanner | `.agents/hooks/skill-security-scanner.js` | Scans `SKILL.md` files for prompt injection overrides, credential harvesting, and C2 exfiltration (`preSkillInvocation`), plus optional `skillspector` CLI integration. |
| Monorepo Cascade Scope v2 | `.agents/hooks/monorepo-cascade-scope.js` | Discovers `pnpm-workspace.yaml` / `package.json#workspaces`, `tsconfig` references, `customEdges`, and root config blast radius to compute downstream impact. |
| Node CVE & Adaptive Policy | `scripts/node-runtime-cve-check.js` | Checks Node.js runtime against CVE baselines offline; flexible for patched existing projects and recommends latest stable LTS (`24.x`) on greenfield repos. |
| Semgrep SAST Rules | `.semgrep.yml` | Static rules (`gov-*`) for continuous polling, `node:` import prefix, `exec` command injection, `eval`, and hardcoded secrets. |

---

## Governance Themes: `standard`, `naval` & Private `local`

1. **`standard` (Default)**: Clean corporate engineering terminology (`Simulation Sandbox`, `[SECURITY GUARD]`, ISO-8601 timestamps).
2. **`naval` (`--theme=naval` / `AGENT_THEME=naval`)**: Public-domain maritime hierarchy (`Bridge`, `Lower Deck`, `Sim Deck`, `[SECURITY OFFICER]`, `Mission YYYY.DDD` clock, `0` extra output tokens via `Zero Theatrical Filler`).
3. **`local` (`--theme=local` / `AGENT_THEME=local` / `AGENT_THEME_FILE=<path>`)**: Resolves private labels, roles, and simulation zone names dynamically at runtime without storing private names in committed files. Lookup order:
   1. `AGENT_THEME_FILE` (or `.agents/.env` `AGENT_THEME_FILE`)
   2. `<projectRoot>/.agents/theme.local.json`
   3. `<projectRoot>/.agent-theme.local.json` (and up to 3 parent workspace directories)
   4. `~/.config/agent-governance/theme.local.json`

Example untracked `.agent-theme.local.json` (excluded from Git via `.gitignore`):

```json
{
  "name": "Alpha Private Theme",
  "clockPrefix": "Cycle",
  "zones": { "bridge": "DeckAlpha", "lowerDeck": "SubDeck", "simBay": "SimArena" },
  "labels": { "guard": "[ALPHA GUARD]", "sim": "[SIM-ARENA]" },
  "roles": { "orchestrator": "AlphaLead" }
}
```

| Standard Role | Naval Alias | Deck | Project Responsibility |
| :--- | :--- | :--- | :--- |
| Human / Product Owner | Captain | Bridge | Project authority, requirements, final `APPROVED` sign-off |
| Lead AI Orchestrator | First Officer | Bridge | Task decomposition, subagent dispatch, Cold Review triage |
| Systems & Logic Analyst | Science & Logic Officer | Bridge | Algorithms, finite state machines, workspace DAG |
| Architecture Lead | Chief Engineer | Bridge | Monorepo boundaries, build & CI pipelines |
| Security Guardrail | Security Officer | Bridge | Pre-tool shell/path guard, Semgrep SAST, skill scan |
| Quality & Health Auditor | Chief Medical Officer | Bridge | Post-edit policy check, KISS/YAGNI/DRY/SOLID minimalism |
| Design System & UX | UX & Comms Officer | Bridge | CLI ergonomics, WCAG accessibility, styling policy |
| Test Automation Runner | Lower-Deck Runner | Lower Deck | Stateless tests & simulations in Simulation Sandbox (`Sim Deck`) |
| Meta-Critic Evaluator | Lower-Deck Evaluator | Lower Deck | Zero-context 3-gate Cold Review (`Paraphraser`, `Critic`, `Verifier`) |

---

## CLI Usage (`bin/stng.js`)

```bash
node ./bin/stng.js help
node ./bin/stng.js init [--provider=gemini] [--theme=standard|naval|local] [--profile=node-backend] [--packs=ui-style,legal-advisory] [--adapters=all] [--allow-tailwind] [--force]
node ./bin/stng.js hook --event=preToolUse --adapter=auto
node ./bin/stng.js adapters [install --target=claude|gemini|cursor|all | status]
node ./bin/stng.js cascade --staged --json
node ./bin/stng.js theme
node ./bin/stng.js guard                  # Pre-tool shell & path guard self-test (alias: shield)
node ./bin/stng.js policy                 # Post-edit policy & KISS self-test (alias: health)
node ./bin/stng.js legal                  # Post-edit legal compliance self-test / --audit
node ./bin/stng.js app-store --audit .    # Mobile App Store & Google Play compliance audit
node ./bin/stng.js style                  # Pre-commit UI/UX style & Anti-AI-Slop guard
node ./bin/stng.js commit-check           # Conventional Commits guard self-test
node ./bin/stng.js scan-skill .agents/skills/security-guardrails
node ./bin/stng.js cve-check              # Offline Node.js CVE & greenfield baseline verification
node ./bin/stng.js circuit:reset          # Clear edit circuit-breaker counters
node ./bin/stng.js audit-stats --by-rule  # Governance, latency, false-positive & Cold Review telemetry
node ./bin/stng.js audit-fp <id> --note "reason"  # Mark an audit event as false positive
node ./bin/stng.js advise                 # Lifecycle-aware repository advisor
node ./bin/stng.js update [--check]       # Security-gated upstream updater
node ./bin/stng.js auto-update [--check]  # Session-start security-gated auto-updater
node ./bin/stng.js demo                   # <1s reproducible quickstart demo
node ./bin/stng.js test                   # Run native node --test suite in Simulation Sandbox
```

---

## Architecture Decision: Zero-Build ESM Runtime + Strict JSDoc Type Safety

`STNG-framework` executes natively as zero-runtime-dependency **ES Modules (`.js`)** verified statically by the **TypeScript compiler (`tsc --noEmit`)**:
- **Zero-Build Portability**: Deterministic hooks (`.agents/hooks/*.js`) carry self-contained JSDoc types and run directly across `Node.js 18–24` and inside non-JavaScript target repositories (Python, Go, Rust) without requiring `tsc`, `node_modules`, or a `dist/` build step.
- **Full Static Type Safety**: `tsconfig.json` (`strict: true`, `allowJs: true`, `checkJs: true`, `noEmit: true`) validates all source, CLI, hook, and test files, while `types/index.d.ts` (`"types"` in `package.json`) provides public API IntelliSense.
- **Dev-Only Tooling**: `typescript` and `@types/node` reside strictly in `devDependencies`; runtime `dependencies` remain empty (`0`).

---

## Core Runtime vs. Opt-In Policy Packs

STNG separates the **Core Governance Runtime** (active in all profiles) from domain-specific **Opt-In Policy Packs** configured in `.agents/policy.json#packs` (or via `stng init --packs=...`):
- **Core Runtime (Always On)**: `pre-tool-shell-guard`, `edit-circuit-breaker`, `post-edit-policy-check` (KISS & anti-polling), `git-commit-guard`, `skill-security-scanner`, `monorepo-cascade-scope`, `audit-log-writer`, and `session-auto-update` (`notify` default + SHA-256 manifest verification).
- **Opt-In Policy Packs**:
  - `ui-style`: Enables `pre-commit-style-guard` (Anti-AI-Slop & Tailwind/inline-style checks).
  - `legal-advisory`: Enables `post-edit-legal-check` (static heuristic warnings; advisory only, not legal certification).
  - `mobile-store`: Enables `app-store-compliance-guard` (App Store & Google Play release checks).

---

## Status & External Tooling
- **Implemented & Tested (`v2.6.0`):** Official provider hook contracts (`claude`, `gemini`, `cursor`, `antigravity`, `generic`), strict JSON-only `stdout` in event mode, `AUTO_UPDATE_MODE=notify` + SHA-256 `.agents/integrity-manifest.json`, Core Runtime vs. Opt-In Policy Packs, zero self-warnings (`pnpm run self:audit`), live CLI schema verification (`scripts/verify-live-cli.sh`), adaptive `.agents/policy.json` with 7 profiles, 10 deterministic hook modules, POSIX shell lexer & symlink/realpath guard, Node CVE & greenfield policy, Monorepo Cascade v2, JSONL observability, `.semgrep.yml` rules, programmatic ESM API (`index.js`), and `stng` CLI (`node --test`).
- **Security & Compatibility Docs:** See [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) and [docs/COMPATIBILITY_MATRIX.md](docs/COMPATIBILITY_MATRIX.md).
- **Optional External Binaries:** `skillspector` CLI integration and Semgrep CI scanning enhance checks when installed on `PATH`; built-in Node.js checks work offline without them.
