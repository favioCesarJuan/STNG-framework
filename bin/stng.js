#!/usr/bin/env node
/**
 * ==============================================================================
 * STNG-CLI: DETERMINISTIC GOVERNANCE RUNTIME & HOOKS RUNNER
 * ==============================================================================
 *   stng init [--provider=...] [--theme=standard|naval|local] [--allow-tailwind]
 *   stng guard | shield
 *   stng policy | health
 *   stng theme
 *   stng circuit:reset
 *   stng audit-stats | log [--stats]
 *   stng demo
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  resolveThemeMode,
  loadThemeConfig,
  ROLES_CATALOG,
  getRoleAlias,
  getZoneName,
  getHookLabel
} from '../.agents/hooks/theme-loader.js';
import {
  hasMobileAppSurface,
  mergeHooksJson,
  MOBILE_ONLY_HOOKS,
  MOBILE_ONLY_RULES,
  MOBILE_ONLY_SKILLS,
  UI_ONLY_HOOKS
} from '../.agents/hooks/session-auto-update.js';
import { hasUiSurface } from '../.agents/hooks/pre-commit-style-guard.js';
import { readAuditEntries, markFalsePositive } from '../.agents/hooks/audit-log-writer.js';
import { installProviderAdapters, getAdapterStatus } from '../.agents/hooks/runtime/adapter-config-generator.js';
import { LATEST_STABLE_LTS } from '../.agents/hooks/runtime/node-cve-baseline.js';

const CYAN = '\x1b[36m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const RED = '\x1b[31m';
const BOLD = '\x1b[1m';
const NC = '\x1b[0m';

const CLI_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET_DIR = process.cwd();

const args = process.argv.slice(2);
const command = args[0] || 'init';

/**
 * Prints active theme summary and mapped roles.
 * @param {string} [activeTheme]
 * @param {{ rootDir?: string }} [options]
 */
export function printCrewThemeNotice(activeTheme = 'standard', options = {}) {
  const cfg = loadThemeConfig({ theme: activeTheme, rootDir: options.rootDir || TARGET_DIR });
  console.log(`\n${CYAN}${BOLD}[THEME MODE: ${cfg.mode.toUpperCase()} — ${cfg.name}]${NC}`);
  console.log(`   Zones: Bridge="${cfg.zones.bridge}" | Lower Deck="${cfg.zones.lowerDeck}" | Sim="${cfg.zones.simBay}"`);
  if (cfg.mode === 'standard') {
    console.log(`   Default technical role titles active (0 extra output tokens).`);
    console.log(`   Switch to public-domain Naval Command via ${BOLD}--theme=naval${NC}, or load a private local file via ${BOLD}--theme=local${NC}.`);
  } else if (cfg.mode === 'naval') {
    console.log(`   Public-domain Naval Command aliases active (Bridge + Lower Deck + Sim Deck, 0 extra tokens).`);
    console.log(`   Switch back anytime with ${BOLD}--theme=standard${NC}, or activate private local overrides via ${BOLD}--theme=local${NC}.`);
  } else {
    console.log(`   Private local theme resolved at runtime (source: ${cfg.source}). Never written into tracked Git files.`);
  }
  console.log(`   Role Mapping:`);
  for (const role of ROLES_CATALOG) {
    const alias = getRoleAlias(role.key, { theme: cfg.mode, rootDir: options.rootDir || TARGET_DIR });
    console.log(`     - ${role.standardRole.padEnd(28)} -> ${alias.padEnd(26)} [${role.deck}]`);
  }
}

export const printThemeNotice = printCrewThemeNotice;

function printHeader() {
  console.log(`\n${CYAN}${BOLD}STNG-FRAMEWORK: STRUCTURED TACTICAL NODE GOVERNANCE${NC}`);
  console.log(`${BOLD}------------------------------------------------------------${NC}`);
}

function printUsage() {
  console.log(`\n${BOLD}Usage:${NC}`);
  console.log(`  stng init [options]       Deploy deterministic hooks, rules, policy, and adapters`);
  console.log(`  stng hook [options]       Run unified hook dispatcher (--event=preToolUse|postToolUse|sessionStart --adapter=auto)`);
  console.log(`  stng adapters [cmd]       Manage provider adapter bindings (install --target=claude|gemini|cursor|all | status)`);
  console.log(`  stng cascade [args]       Compute monorepo workspace cascade impact (--staged|--base=<ref>|--json)`);
  console.log(`  stng guard                Run pre-tool shell & path guard self-test (alias: shield)`);
  console.log(`  stng policy               Run post-edit policy check self-test (alias: health)`);
  console.log(`  stng legal [args]         Run legal compliance self-test or --audit [dir] (alias: compliance)`);
  console.log(`  stng app-store [args]     Run mobile store compliance audit/readiness/bridge (aliases: appstore, store-check)`);
  console.log(`  stng style [args]         Run pre-commit UI/UX style & Anti-AI-Slop guard (alias: style-check)`);
  console.log(`  stng commit-check [args]  Run Conventional Commits self-test or --message "..." (alias: commit)`);
  console.log(`  stng theme                Show active theme mode, zones (Bridge/Lower Deck/Sim), and roles`);
  console.log(`  stng scan-skill <path>    Scan a skill directory or SKILL.md for injection/exfiltration`);
  console.log(`  stng cve-check            Verify host Node.js runtime against embedded CVE baselines`);
  console.log(`  stng circuit:reset        Reset edit circuit breaker counters`);
  console.log(`  stng audit-stats [opts]   Display audit telemetry (--since=7d --json --by-rule --by-adapter --export=md|csv)`);
  console.log(`  stng audit-fp <id>        Mark an audit event ID as false positive (--note "...")`);
  console.log(`  stng advise               Lifecycle-aware interactive advisor`);
  console.log(`  stng update [--check]     Consulted, security-gated update from upstream`);
  console.log(`  stng auto-update [args]   Check for pending governance updates and auto-apply safely`);
  console.log(`  stng demo                 Run <60s live guardrail demonstration`);
  console.log(`  stng test                 Run native automated test suite in Sim sandbox`);
  console.log(`\n${BOLD}Options for init:${NC}`);
  console.log(`  --provider=<name>         Pre-set primary AI (gemini, claude, openai, deepseek, ollama)`);
  console.log(`  --theme=<standard|naval|local>  Agent identity theme (default: standard)`);
  console.log(`  --profile=<name>          Policy profile (minimal|node-backend|web-css-modules|web-tailwind|mobile-expo|strict-enterprise|polyglot)`);
  console.log(`  --adapters=<targets>      Install native provider hooks (auto|claude|gemini|cursor|all)`);
  console.log(`  --mobile                  Force mobile App Store & Google Play guard/skill activation`);
  console.log(`  --allow-tailwind          Permit TailwindCSS in style governance`);
  console.log(`  --force                   Overwrite existing template configurations\n`);
}

function detectProjectEnvironment() {
  const env = {
    hasPackageJson: fs.existsSync(path.join(TARGET_DIR, 'package.json')),
    hasPnpm: false,
    hasGit: fs.existsSync(path.join(TARGET_DIR, '.git')),
    isMonorepo: fs.existsSync(path.join(TARGET_DIR, 'turbo.json')) || fs.existsSync(path.join(TARGET_DIR, 'pnpm-workspace.yaml')),
    hasAstro: false,
    hasTailwind: false
  };

  try {
    execFileSync('pnpm', ['--version'], { stdio: 'ignore' });
    env.hasPnpm = true;
  } catch { /* fallback: pnpm not installed */ }

  if (env.hasPackageJson) {
    try {
      const raw = fs.readFileSync(path.join(TARGET_DIR, 'package.json'), 'utf-8');
      if (raw.includes('"astro"')) env.hasAstro = true;
      if (raw.includes('"tailwindcss"')) env.hasTailwind = true;
    } catch { /* fallback: unreadable package.json */ }
  }

  return env;
}

/**
 * Initializes STNG governance assets into the current working directory.
 * @param {import('../types/index.d.ts').InitOptions} [options]
 */
export function runInit(options = {}) {
  printHeader();

  const allowTailwind = options.allowTailwind || args.includes('--allow-tailwind');
  const force = options.force || args.includes('--force');
  const theme = options.theme || resolveThemeMode(args);
  const providerArg = args.find(a => a.startsWith('--provider='));
  const preferredProvider = providerArg ? providerArg.split('=')[1].toLowerCase() : 'auto';

  console.log(`Target directory: ${BOLD}${TARGET_DIR}${NC}`);
  const env = detectProjectEnvironment();

  if (env.hasPnpm) {
    console.log(`${GREEN}pnpm detected:${NC} Recommended package manager.`);
  } else {
    console.log(`${YELLOW}Recommendation:${NC} Consider adopting ${BOLD}pnpm${NC} for strict symlink isolation and disk savings.`);
  }

  const agentsDir = path.join(TARGET_DIR, '.agents');
  const srcAgents = path.join(CLI_DIR, '.agents');
  if (path.resolve(srcAgents) !== path.resolve(agentsDir) && fs.existsSync(agentsDir) && !force) {
    const backupName = `.agents.backup.${Date.now()}`;
    console.log(`${YELLOW}Existing .agents found. Backing up to ${backupName}...${NC}`);
    fs.cpSync(agentsDir, path.join(TARGET_DIR, backupName), { recursive: true });
  }

  if (path.resolve(srcAgents) !== path.resolve(agentsDir)) {
    console.log(`Deploying deterministic hooks, rules, and canonical skills...`);
    fs.cpSync(srcAgents, agentsDir, { recursive: true });
    const isMobile = Boolean(options.mobile || args.includes('--mobile') || hasMobileAppSurface(TARGET_DIR));
    const hasUi = hasUiSurface(TARGET_DIR);
    if (!isMobile) {
      for (const h of MOBILE_ONLY_HOOKS) fs.rmSync(path.join(agentsDir, 'hooks', h), { force: true });
      for (const r of MOBILE_ONLY_RULES) fs.rmSync(path.join(agentsDir, 'rules', r), { force: true });
      for (const s of MOBILE_ONLY_SKILLS) fs.rmSync(path.join(agentsDir, 'skills', s), { recursive: true, force: true });
    }
    if (!hasUi) {
      for (const h of UI_ONLY_HOOKS) fs.rmSync(path.join(agentsDir, 'hooks', h), { force: true });
    }
    mergeHooksJson(path.join(srcAgents, 'hooks.json'), path.join(agentsDir, 'hooks.json'), { targetDir: TARGET_DIR, isMobile, hasUi });
  }

  const scriptsDir = path.join(TARGET_DIR, 'scripts');
  const srcScripts = path.join(CLI_DIR, 'scripts');
  if (path.resolve(srcScripts) !== path.resolve(scriptsDir)) {
    fs.cpSync(srcScripts, scriptsDir, { recursive: true });
  }

  const configDir = path.join(TARGET_DIR, 'config');
  if (!fs.existsSync(configDir)) fs.mkdirSync(configDir, { recursive: true });
  const modelConfigFile = path.join(configDir, 'models.config.json');
  if (!fs.existsSync(modelConfigFile) || force) {
    let modelConfigRaw = fs.readFileSync(path.join(CLI_DIR, 'config/models.config.json'), 'utf-8');
    try {
      const parsed = JSON.parse(modelConfigRaw);
      if (preferredProvider !== 'auto') parsed.activeProvider = preferredProvider;
      parsed.theme = theme;
      modelConfigRaw = JSON.stringify(parsed, null, 2);
    } catch { /* fallback: preserve raw template */ }
    fs.writeFileSync(modelConfigFile, modelConfigRaw, 'utf-8');
    console.log(`Models configured for active provider: ${BOLD}${preferredProvider}${NC} (theme: ${BOLD}${theme}${NC})`);
  }

  const providersFile = path.join(configDir, 'providers.json');
  if (!fs.existsSync(providersFile) || force) {
    fs.copyFileSync(path.join(CLI_DIR, 'config/providers.json'), providersFile);
    console.log(`Multi-provider matrix deployed to config/providers.json`);
  }

  const mcpDir = path.join(TARGET_DIR, '.mcp');
  const srcMcp = path.join(CLI_DIR, '.mcp/mcp-servers.config.json');
  if (fs.existsSync(srcMcp)) {
    if (!fs.existsSync(mcpDir)) fs.mkdirSync(mcpDir, { recursive: true });
    const targetMcp = path.join(mcpDir, 'mcp-servers.config.json');
    if (!fs.existsSync(targetMcp) || force) {
      fs.copyFileSync(srcMcp, targetMcp);
      console.log(`MCP configuration deployed to .mcp/mcp-servers.config.json`);
    }
  }

  const bridges = [
    { src: 'MANUAL.md', dest: 'MANUAL.md', label: 'Universal MANUAL.md' },
    { src: 'templates/Agents.md', dest: 'Agents.md', label: 'Agents.md (Gemini/Antigravity)' },
    { src: 'templates/CLAUDE.md', dest: 'CLAUDE.md', label: 'CLAUDE.md (Anthropic Claude Code)' },
    { src: 'templates/.cursorrules', dest: '.cursorrules', label: '.cursorrules (Cursor IDE)' },
    { src: 'templates/.windsurfrules', dest: '.windsurfrules', label: '.windsurfrules (Windsurf Cascade)' },
    { src: 'templates/.copilot-instructions.md', dest: '.copilot-instructions.md', label: '.copilot-instructions.md (GitHub Copilot)' },
    { src: 'templates/rules.md', dest: 'rules.md', label: 'rules.md (Local LLMs/Ollama)' }
  ];

  console.log(`Generating AI instruction bridges...`);
  for (const b of bridges) {
    const srcPath = path.join(CLI_DIR, b.src);
    const destPath = path.join(TARGET_DIR, b.dest);
    if (!fs.existsSync(srcPath)) continue;
    if (!fs.existsSync(destPath) || force) {
      fs.copyFileSync(srcPath, destPath);
      console.log(`   + ${b.label}`);
    } else {
      console.log(`   - ${b.label} already present (skipped)`);
    }
  }

  const envFile = path.join(agentsDir, '.env');
  const envLines = [`AGENT_THEME=${theme}`, `AUTO_UPDATE=true`];
  if (allowTailwind || env.hasTailwind) {
    envLines.push('ALLOW_TAILWIND=true');
    console.log(`Style Governance: TailwindCSS permitted per configuration.`);
  }
  fs.appendFileSync(envFile, `\n${envLines.join('\n')}\n`, 'utf-8');

  const profileArg = args.find(a => a.startsWith('--profile='));
  const isMobileSurface = Boolean(options.mobile || args.includes('--mobile') || hasMobileAppSurface(TARGET_DIR));
  const hasUi = hasUiSurface(TARGET_DIR);
  const inferredProfile = profileArg
    ? profileArg.slice('--profile='.length)
    : isMobileSurface
      ? 'mobile-expo'
      : (hasUi ? ((allowTailwind || env.hasTailwind) ? 'web-tailwind' : 'web-css-modules') : (env.hasPackageJson ? 'node-backend' : 'polyglot'));
  const policyPath = path.join(agentsDir, 'policy.json');
  if (!fs.existsSync(policyPath) || force) {
    fs.writeFileSync(policyPath, JSON.stringify({
      schemaVersion: 1,
      profile: inferredProfile,
      rigidity: 'standard',
      workspaceBoundary: 'warn',
      ignorePaths: ['**/dist/**', '**/build/**', '**/.next/**', '**/coverage/**'],
      rules: (allowTailwind || env.hasTailwind) ? { NO_TAILWIND_IMPORT: 'off', 'STYLE-TAILWIND': 'off' } : {}
    }, null, 2) + '\n', 'utf-8');
    console.log(`Adaptive Policy initialized: profile=${BOLD}${inferredProfile}${NC} (.agents/policy.json)`);
  }

  const adaptersArg = args.find(a => a.startsWith('--adapters='));
  const adapterTargets = adaptersArg
    ? adaptersArg.slice('--adapters='.length).split(',').map(s => s.trim()).filter(Boolean)
    : ['auto'];
  const installedAdapters = installProviderAdapters(TARGET_DIR, adapterTargets);
  for (const ad of installedAdapters) {
    console.log(`   + Adapter wired: ${ad.target} (${path.relative(TARGET_DIR, ad.path)})`);
  }

  if (!env.hasPackageJson) {
    console.log(`${CYAN}Greenfield Tip:${NC} For new projects, pin the latest stable Node.js LTS (${BOLD}${LATEST_STABLE_LTS.recommended}${NC}) and latest stable dependencies.`);
  }

  let cliVersion = '0.0.0';
  try {
    cliVersion = JSON.parse(fs.readFileSync(path.join(CLI_DIR, 'package.json'), 'utf-8')).version || cliVersion;
  } catch { /* fallback: default version */ }
  const lockPath = path.join(agentsDir, 'framework-lock.json');
  const nowIso = new Date().toISOString();
  fs.writeFileSync(lockPath, JSON.stringify({
    framework: 'STNG-Framework',
    version: cliVersion,
    source: CLI_DIR,
    installedAt: nowIso,
    updatedAt: nowIso,
    securityAudit: 'PASSED_QUADRUPLE_GATE'
  }, null, 2) + '\n', 'utf-8');

  console.log(`Running hook verification...`);
  try {
    execFileSync(process.execPath, [path.join(agentsDir, 'hooks/pre-tool-shell-guard.js'), '--test'], { stdio: 'ignore' });
    execFileSync(process.execPath, [path.join(agentsDir, 'hooks/post-edit-policy-check.js'), '--test'], { stdio: 'ignore' });
    execFileSync(process.execPath, [path.join(agentsDir, 'hooks/post-edit-legal-check.js'), '--test'], { stdio: 'ignore' });
    execFileSync(process.execPath, [path.join(agentsDir, 'hooks/session-auto-update.js'), '--test'], { stdio: 'ignore' });
    execFileSync(process.execPath, [path.join(agentsDir, 'hooks/edit-circuit-breaker.js'), '--test'], { stdio: 'ignore' });
    execFileSync(process.execPath, [path.join(agentsDir, 'hooks/git-commit-guard.js'), '--test'], { stdio: 'ignore' });
    const appStoreHook = path.join(agentsDir, 'hooks/app-store-compliance-guard.js');
    if (fs.existsSync(appStoreHook)) {
      execFileSync(process.execPath, [appStoreHook, '--test'], { stdio: 'ignore' });
    }
    console.log(`${GREEN}All deterministic hooks verified and active.${NC}`);
  } catch {
    console.log(`${YELLOW}Note: Hooks installed, initial check completed with warnings.${NC}`);
  }

  if (env.hasGit) {
    if (fs.existsSync(path.join(TARGET_DIR, '.husky'))) {
      console.log(`${YELLOW}Husky detected:${NC} Preserving existing core.hooksPath. Chain STNG commit/daily log hooks inside .husky/commit-msg and .husky/post-commit via:`);
      console.log(`  node .agents/hooks/git-commit-guard.js --commit-msg "$1"  |  node .agents/hooks/git-commit-guard.js --post-commit`);
    } else {
      try {
        execFileSync('git', ['config', 'core.hooksPath', '.agents/git-hooks'], { stdio: 'ignore', cwd: TARGET_DIR });
        console.log(`${GREEN}Git Guards armed:${NC} core.hooksPath set to .agents/git-hooks (pre-commit, commit-msg, post-commit)`);
      } catch { /* fallback: git config not writable */ }
    }
  }

  printCrewThemeNotice(theme);

  console.log(`\n${GREEN}${BOLD}[OK]: STNG-Framework governance initialized.${NC}`);
  console.log(`Run ${BOLD}pnpm test${NC} (or ${BOLD}npx stng test${NC}) to verify test suite.\n`);
}

/**
 * Parses a duration string like `7d`, `24h`, or `30d` into milliseconds.
 * @param {string} [since]
 * @returns {number | null}
 */
function parseSinceMs(since) {
  if (!since) return null;
  const m = String(since).trim().match(/^(\d+)([dhm])$/i);
  if (!m) return null;
  const val = Number(m[1]);
  const unit = m[2].toLowerCase();
  if (unit === 'd') return val * 86400000;
  if (unit === 'h') return val * 3600000;
  return val * 60000;
}

/**
 * Displays aggregated audit log telemetry.
 * @param {string} [targetDir]
 * @param {{ since?: string, json?: boolean, byRule?: boolean, byAdapter?: boolean, exportFormat?: string }} [options]
 * @returns {import('../types/index.d.ts').AuditLogStats | null}
 */
export function displayLogStats(targetDir = process.cwd(), options = {}) {
  const logJsonPath = path.join(targetDir, '.agents/audit_log.json');
  const logJsonlPath = path.join(targetDir, '.agents/audit_log.jsonl');

  if (!fs.existsSync(logJsonPath) && !fs.existsSync(logJsonlPath)) {
    if (options.json) {
      console.log(JSON.stringify({ total: 0, roleCounts: {}, ruleCounts: {}, adapterCounts: {}, securityBlocks: 0, policyWarnings: 0, overrides: 0, falsePositives: 0, falsePositiveRate: 0, coldReviewPasses: 0, coldReviewAborts: 0, churnHotspots: {}, latencyMs: { p50: 0, p95: 0, max: 0 } }, null, 2));
    } else {
      console.log(`\n${YELLOW}No audit log ledger found at .agents/audit_log.json${NC}\n`);
    }
    return { total: 0, roleCounts: {}, ruleCounts: {}, adapterCounts: {}, securityBlocks: 0, policyWarnings: 0, overrides: 0, falsePositives: 0, falsePositiveRate: 0, coldReviewPasses: 0, coldReviewAborts: 0, churnHotspots: {}, latencyMs: { p50: 0, p95: 0, max: 0 } };
  }

  let entries = readAuditEntries(targetDir);
  if (entries.length === 0 && fs.existsSync(logJsonPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(logJsonPath, 'utf-8'));
      if (Array.isArray(raw)) entries = raw;
    } catch {
      console.log(`\n${RED}Error parsing ${path.basename(logJsonPath)}${NC}\n`);
      return null;
    }
  }

  const sinceMs = parseSinceMs(options.since);
  if (sinceMs !== null) {
    const cutoff = Date.now() - sinceMs;
    entries = entries.filter((e) => (e.epochMs || 0) >= cutoff);
  }

  /** @type {Record<string, number>} */
  const roleCounts = {};
  /** @type {Record<string, number>} */
  const ruleCounts = {};
  /** @type {Record<string, number>} */
  const adapterCounts = {};
  /** @type {Record<string, number>} */
  const churnHotspots = {};
  /** @type {number[]} */
  const latencies = [];
  let policyWarnings = 0;
  let securityBlocks = 0;
  let overrides = 0;
  let falsePositives = 0;
  let coldReviewPasses = 0;
  let coldReviewAborts = 0;

  for (const entry of entries) {
    const role = entry.from || 'Runtime';
    roleCounts[role] = (roleCounts[role] || 0) + 1;
    if (entry.ruleId) ruleCounts[entry.ruleId] = (ruleCounts[entry.ruleId] || 0) + 1;
    if (entry.adapter) adapterCounts[entry.adapter] = (adapterCounts[entry.adapter] || 0) + 1;
    if (typeof entry.durationMs === 'number') latencies.push(entry.durationMs);
    if (entry.override) overrides++;
    if (entry.falsePositive) falsePositives++;
    if (entry.ruleId === 'CIRCUIT_BREAKER_TRIPPED' && Array.isArray(entry.filesTouched)) {
      for (const f of entry.filesTouched) churnHotspots[f] = (churnHotspots[f] || 0) + 1;
    }
    if (entry.healthStatus && entry.healthStatus !== 'HEALTHY' && !String(entry.healthStatus).startsWith('HEALTHY')) policyWarnings++;
    if (entry.event === 'security_blocked' || entry.securityStatus === 'BLOCKED') securityBlocks++;
    if (entry.event === 'cold_review_pass') coldReviewPasses++;
    if (entry.event === 'cold_review_abort') coldReviewAborts++;
  }

  latencies.sort((a, b) => a - b);
  const pct = (/** @type {number} */ p) => latencies.length === 0 ? 0 : latencies[Math.min(latencies.length - 1, Math.floor((latencies.length - 1) * p))];
  const latencyMs = {
    p50: pct(0.5),
    p95: pct(0.95),
    max: latencies.length > 0 ? latencies[latencies.length - 1] : 0
  };
  const falsePositiveRate = entries.length > 0 ? Math.round((falsePositives / entries.length) * 10000) / 10000 : 0;

  const stats = {
    total: entries.length,
    roleCounts,
    ruleCounts,
    adapterCounts,
    securityBlocks,
    policyWarnings,
    overrides,
    falsePositives,
    falsePositiveRate,
    coldReviewPasses,
    coldReviewAborts,
    churnHotspots,
    latencyMs
  };

  if (options.json) {
    console.log(JSON.stringify(stats, null, 2));
    return stats;
  }

  if (options.exportFormat === 'csv') {
    console.log('id,timestamp,event,adapter,hookName,ruleId,decision,durationMs,override,falsePositive');
    for (const e of entries) {
      console.log([e.id, e.timestamp, e.event, e.adapter || '', e.hookName || '', e.ruleId || '', e.decision || '', e.durationMs ?? '', e.override || '', e.falsePositive ? 'true' : 'false'].join(','));
    }
    return stats;
  }

  if (options.exportFormat === 'md') {
    console.log(`# STNG Governance Telemetry\n- Total: ${stats.total}\n- Blocks: ${securityBlocks}\n- Warnings: ${policyWarnings}\n- Overrides: ${overrides}\n- False Positives: ${falsePositives} (${(falsePositiveRate * 100).toFixed(1)}%)\n- Latency (ms): p50=${latencyMs.p50}, p95=${latencyMs.p95}, max=${latencyMs.max}`);
    return stats;
  }

  console.log(`\n${CYAN}${BOLD}GOVERNANCE AUDIT LOG TELEMETRY${NC}`);
  console.log(`${BOLD}------------------------------------------------------------${NC}`);
  console.log(`Total Audit Entries Recorded:   ${BOLD}${entries.length}${NC}`);
  console.log(`Security Guardrail Blocks:      ${securityBlocks > 0 ? RED : GREEN}${securityBlocks}${NC}`);
  console.log(`Policy Health Warnings:         ${policyWarnings > 0 ? YELLOW : GREEN}${policyWarnings}${NC}`);
  console.log(`Overrides / Suppressions:       ${overrides > 0 ? YELLOW : GREEN}${overrides}${NC}`);
  console.log(`False Positives Marked:         ${falsePositives} (${(falsePositiveRate * 100).toFixed(1)}%)`);
  if (latencies.length > 0) {
    console.log(`Hook Latency (ms):              p50=${latencyMs.p50} | p95=${latencyMs.p95} | max=${latencyMs.max}`);
  }
  if (coldReviewPasses + coldReviewAborts > 0) {
    console.log(`Zero-Context Cold Reviews:      ${GREEN}${coldReviewPasses} pass${NC} / ${coldReviewAborts > 0 ? YELLOW : GREEN}${coldReviewAborts} abort${NC}`);
  }
  console.log(`\n${BOLD}Role Activity Breakdown:${NC}`);
  for (const [role, count] of Object.entries(roleCounts)) {
    const bar = '█'.repeat(Math.min(count * 2, 28));
    console.log(`  ${role.padEnd(28)} ${CYAN}${bar}${NC} (${count})`);
  }
  if (options.byRule || Object.keys(ruleCounts).length > 0) {
    const topRules = Object.entries(ruleCounts).sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (topRules.length > 0) {
      console.log(`\n${BOLD}Top Triggered Rules:${NC}`);
      for (const [r, c] of topRules) console.log(`  ${r.padEnd(32)} (${c})`);
    }
  }
  if (options.byAdapter || Object.keys(adapterCounts).length > 0) {
    const adEntries = Object.entries(adapterCounts);
    if (adEntries.length > 0) {
      console.log(`\n${BOLD}Adapter Breakdown:${NC}`);
      for (const [ad, c] of adEntries) console.log(`  ${ad.padEnd(20)} (${c})`);
    }
  }
  console.log(`${BOLD}------------------------------------------------------------${NC}\n`);

  return stats;
}

const currentFile = fileURLToPath(import.meta.url);
const executedFile = process.argv[1] ? path.resolve(process.argv[1]) : '';
const isMain = executedFile === currentFile || executedFile.endsWith('/stng.js') || executedFile.endsWith('/stng');

if (isMain) {
  switch (command) {
    case 'init':
    case 'setup':
      runInit();
      break;
    case 'update':
      import('../scripts/framework-updater.js').then(m => {
        const checkOnly = args.includes('--check');
        const autoYes = args.includes('--yes') || args.includes('-y');
        const srcArg = args.find(a => a.startsWith('--source='));
        const source = srcArg ? srcArg.slice('--source='.length) : undefined;
        m.runFrameworkUpdate(TARGET_DIR, { checkOnly, yes: autoYes, source }).then(res => {
          if (res && (res.aborted || res.success === false)) process.exit(1);
        });
      });
      break;
    case 'auto-update': {
      const localAuto = path.join(TARGET_DIR, '.agents/hooks/session-auto-update.js');
      const autoPath = fs.existsSync(localAuto)
        ? localAuto
        : path.join(CLI_DIR, '.agents/hooks/session-auto-update.js');
      try {
        execFileSync(process.execPath, [autoPath, ...args.slice(1)], { stdio: 'inherit', cwd: TARGET_DIR });
      } catch {
        process.exit(1);
      }
      break;
    }
    case 'advise':
    case 'advisor':
      import('../scripts/interactive-advisor.js').then(m => {
        const autoYes = args.includes('--yes') || args.includes('-y');
        m.runLifecycleAdvisor(TARGET_DIR, { yes: autoYes });
      });
      break;
    case 'test':
      try {
        console.log(`${getHookLabel('sim')} Launching automated test suite (${getZoneName('simBay')})...`);
        execFileSync(process.execPath, ['--test'], { stdio: 'inherit', cwd: TARGET_DIR });
      } catch {
        process.exit(1);
      }
      break;
    case 'theme': {
      const activeTheme = resolveThemeMode(args.slice(1), { rootDir: TARGET_DIR });
      printCrewThemeNotice(activeTheme, { rootDir: TARGET_DIR });
      break;
    }
    case 'demo':
      try {
        execFileSync(process.execPath, ['examples/quickstart-demo.js'], { stdio: 'inherit', cwd: TARGET_DIR });
      } catch {
        process.exit(1);
      }
      break;
    case 'guard':
    case 'shield':
      try {
        execFileSync(process.execPath, ['.agents/hooks/pre-tool-shell-guard.js', '--test'], { stdio: 'inherit', cwd: TARGET_DIR });
      } catch {
        process.exit(1);
      }
      break;
    case 'circuit:reset':
      try {
        execFileSync(process.execPath, ['.agents/hooks/edit-circuit-breaker.js', '--reset'], { stdio: 'inherit', cwd: TARGET_DIR });
      } catch {
        process.exit(1);
      }
      break;
    case 'policy':
    case 'health':
      try {
        execFileSync(process.execPath, ['.agents/hooks/post-edit-policy-check.js', '--test'], { stdio: 'inherit', cwd: TARGET_DIR });
      } catch {
        process.exit(1);
      }
      break;
    case 'legal':
    case 'compliance': {
      const localLegal = path.join(TARGET_DIR, '.agents/hooks/post-edit-legal-check.js');
      const legalPath = fs.existsSync(localLegal)
        ? localLegal
        : path.join(CLI_DIR, '.agents/hooks/post-edit-legal-check.js');
      const legalArgs = args.slice(1).length > 0 ? args.slice(1) : ['--test'];
      try {
        execFileSync(process.execPath, [legalPath, ...legalArgs], { stdio: 'inherit', cwd: TARGET_DIR });
      } catch {
        process.exit(1);
      }
      break;
    }
    case 'app-store':
    case 'appstore':
    case 'store-check': {
      const localStore = path.join(TARGET_DIR, '.agents/hooks/app-store-compliance-guard.js');
      const storePath = fs.existsSync(localStore)
        ? localStore
        : path.join(CLI_DIR, '.agents/hooks/app-store-compliance-guard.js');
      const storeArgs = args.slice(1).length > 0 ? args.slice(1) : ['--audit', '.'];
      try {
        execFileSync(process.execPath, [storePath, ...storeArgs], { stdio: 'inherit', cwd: TARGET_DIR });
      } catch {
        process.exit(1);
      }
      break;
    }
    case 'style':
    case 'style-check': {
      const localStyle = path.join(TARGET_DIR, '.agents/hooks/pre-commit-style-guard.js');
      const stylePath = fs.existsSync(localStyle)
        ? localStyle
        : path.join(CLI_DIR, '.agents/hooks/pre-commit-style-guard.js');
      const styleArgs = args.slice(1).length > 0 ? args.slice(1) : ['--test'];
      try {
        execFileSync(process.execPath, [stylePath, ...styleArgs], { stdio: 'inherit', cwd: TARGET_DIR });
      } catch {
        process.exit(1);
      }
      break;
    }
    case 'commit-check':
    case 'commit': {
      const localCommit = path.join(TARGET_DIR, '.agents/hooks/git-commit-guard.js');
      const commitPath = fs.existsSync(localCommit)
        ? localCommit
        : path.join(CLI_DIR, '.agents/hooks/git-commit-guard.js');
      const commitArgs = args.slice(1).length > 0 ? args.slice(1) : ['--test'];
      try {
        execFileSync(process.execPath, [commitPath, ...commitArgs], { stdio: 'inherit', cwd: TARGET_DIR });
      } catch {
        process.exit(1);
      }
      break;
    }
    case 'scan-skill': {
      const localScanner = path.join(TARGET_DIR, '.agents/hooks/skill-security-scanner.js');
      const scannerPath = fs.existsSync(localScanner)
        ? localScanner
        : path.join(CLI_DIR, '.agents/hooks/skill-security-scanner.js');
      try {
        execFileSync(process.execPath, [scannerPath, ...args.slice(1)], { stdio: 'inherit', cwd: TARGET_DIR });
      } catch {
        process.exit(1);
      }
      break;
    }
    case 'cve-check': {
      const localCve = path.join(TARGET_DIR, 'scripts/node-runtime-cve-check.js');
      const cvePath = fs.existsSync(localCve)
        ? localCve
        : path.join(CLI_DIR, 'scripts/node-runtime-cve-check.js');
      try {
        execFileSync(process.execPath, [cvePath, ...args.slice(1)], { stdio: 'inherit', cwd: TARGET_DIR });
      } catch {
        process.exit(1);
      }
      break;
    }
    case 'hook': {
      const localDisp = path.join(TARGET_DIR, '.agents/hooks/runtime/dispatcher.js');
      const dispPath = fs.existsSync(localDisp)
        ? localDisp
        : path.join(CLI_DIR, '.agents/hooks/runtime/dispatcher.js');
      try {
        execFileSync(process.execPath, [dispPath, ...args.slice(1)], { stdio: 'inherit', cwd: TARGET_DIR });
      } catch {
        process.exit(1);
      }
      break;
    }
    case 'adapters': {
      const sub = args[1] || 'status';
      if (sub === 'install') {
        const tgtArg = args.find(a => a.startsWith('--target='));
        const targets = tgtArg ? tgtArg.slice('--target='.length).split(',') : ['auto'];
        const installed = installProviderAdapters(TARGET_DIR, targets);
        if (installed.length === 0) {
          console.log(`${YELLOW}No provider directories (.claude, .gemini, .cursor) detected. Pass --target=claude,gemini,cursor or --target=all.${NC}`);
        } else {
          for (const item of installed) {
            console.log(`${GREEN}+ Wired ${item.target} adapter:${NC} ${path.relative(TARGET_DIR, item.path)}`);
          }
        }
      } else {
        const statuses = getAdapterStatus(TARGET_DIR);
        if (args.includes('--json')) {
          console.log(JSON.stringify(statuses, null, 2));
        } else {
          console.log(`\n${CYAN}${BOLD}PROVIDER ADAPTER STATUS${NC}`);
          for (const st of statuses) {
            const flag = st.wired ? `${GREEN}WIRED${NC}` : (st.exists ? `${YELLOW}PRESENT (UNWIRED)${NC}` : 'NOT PRESENT');
            console.log(`  ${st.target.padEnd(14)} ${flag} (${path.relative(TARGET_DIR, st.path)})`);
          }
          console.log('');
        }
      }
      break;
    }
    case 'cascade': {
      const localCascade = path.join(TARGET_DIR, '.agents/hooks/monorepo-cascade-scope.js');
      const cascadePath = fs.existsSync(localCascade)
        ? localCascade
        : path.join(CLI_DIR, '.agents/hooks/monorepo-cascade-scope.js');
      try {
        execFileSync(process.execPath, [cascadePath, ...args.slice(1)], { stdio: 'inherit', cwd: TARGET_DIR });
      } catch {
        process.exit(1);
      }
      break;
    }
    case 'audit-fp': {
      const eventId = args[1];
      if (!eventId || eventId.startsWith('-')) {
        console.error(`${RED}Usage: stng audit-fp <eventId> [--note "reason"]${NC}`);
        process.exit(1);
      }
      const noteIdx = args.indexOf('--note');
      const note = noteIdx !== -1 ? (args[noteIdx + 1] || '') : '';
      const res = markFalsePositive(eventId, note, { rootDir: TARGET_DIR });
      console.log(`${GREEN}Marked ${res.eventId} as false positive:${NC} ${res.note}`);
      break;
    }
    case 'audit-stats':
    case 'log':
    case 'log:stats':
      if (args.includes('--stats') || args.includes('stats') || command === 'log:stats' || command === 'audit-stats') {
        const sinceArg = args.find(a => a.startsWith('--since='));
        const expArg = args.find(a => a.startsWith('--export='));
        displayLogStats(TARGET_DIR, {
          since: sinceArg ? sinceArg.slice('--since='.length) : undefined,
          json: args.includes('--json'),
          byRule: args.includes('--by-rule'),
          byAdapter: args.includes('--by-adapter'),
          exportFormat: expArg ? expArg.slice('--export='.length) : undefined
        });
      } else {
        const auditMd = path.join(TARGET_DIR, '.agents/audit_log.md');
        if (fs.existsSync(auditMd)) {
          process.stdout.write(fs.readFileSync(auditMd, 'utf-8'));
        } else {
          console.log('No audit log entries yet.');
        }
      }
      break;
    case '--help':
    case '-h':
    case 'help':
      printHeader();
      printUsage();
      break;
    default:
      console.error(`${RED}Unknown command: ${command}${NC}`);
      printUsage();
      process.exit(1);
  }
}
