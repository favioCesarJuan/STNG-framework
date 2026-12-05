#!/usr/bin/env node
/**
 * ==============================================================================
 * STNG-CLI: DETERMINISTIC GOVERNANCE RUNTIME & HOOKS RUNNER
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
import { markFalsePositive } from '../.agents/hooks/audit-log-writer.js';
import { installProviderAdapters, getAdapterStatus } from '../.agents/hooks/runtime/adapter-config-generator.js';
import { executeInit } from './lib/init-command.js';
import { executeAuditStats } from './lib/telemetry-command.js';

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
  console.log(`   Role Mapping:`);
  for (const role of ROLES_CATALOG) {
    const alias = getRoleAlias(role.key, { theme: cfg.mode, rootDir: options.rootDir || TARGET_DIR });
    console.log(`     - ${role.standardRole.padEnd(28)} -> ${alias.padEnd(26)} [${role.deck}]`);
  }
}

export const printThemeNotice = printCrewThemeNotice;

function printHeader() {
  console.log(`\n${CYAN}${BOLD}STNG-FRAMEWORK: AGENT GOVERNANCE RUNTIME${NC}`);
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
  console.log(`  stng legal [args]         Run legal advisory self-test or --audit [dir] (alias: compliance)`);
  console.log(`  stng app-store [args]     Run mobile store compliance audit/readiness (aliases: appstore, store-check)`);
  console.log(`  stng style [args]         Run pre-commit UI/UX style guard (alias: style-check)`);
  console.log(`  stng commit-check [args]  Run Conventional Commits self-test or --message "..." (alias: commit)`);
  console.log(`  stng theme                Show active theme mode and role mappings`);
  console.log(`  stng scan-skill <path>    Scan a skill directory or SKILL.md for injection/exfiltration`);
  console.log(`  stng cve-check            Verify host Node.js runtime against embedded CVE baselines`);
  console.log(`  stng circuit:reset        Reset edit circuit breaker counters`);
  console.log(`  stng audit-stats [opts]   Display audit telemetry (--since=7d --json --by-rule --by-adapter --export=md|csv)`);
  console.log(`  stng audit-fp <id>        Mark an audit event ID as false positive (--note "...")`);
  console.log(`  stng advise               Lifecycle-aware repository advisor`);
  console.log(`  stng update [--check]     Security-verified update from upstream`);
  console.log(`  stng auto-update [args]   Check for pending governance updates`);
  console.log(`  stng demo                 Run <1s live guardrail demonstration`);
  console.log(`  stng test                 Run native automated test suite\n`);
}

/** @param {import('../types/index.d.ts').InitOptions} [options] */
export function runInit(options = {}) {
  executeInit({ ...options, args, targetDir: TARGET_DIR }, printHeader, printCrewThemeNotice);
}

/**
 * @param {string} [targetDir]
 * @param {{ since?: string, json?: boolean, byRule?: boolean, byAdapter?: boolean, exportFormat?: string }} [options]
 * @returns {import('../types/index.d.ts').AuditLogStats | null}
 */
export function displayLogStats(targetDir = process.cwd(), options = {}) {
  return executeAuditStats(targetDir, options);
}

/** @param {string} relPath @param {string[]} cliArgs */
function runLocalOrCliScript(relPath, cliArgs) {
  const local = path.join(TARGET_DIR, relPath);
  const resolved = fs.existsSync(local) ? local : path.join(CLI_DIR, relPath);
  try {
    execFileSync(process.execPath, [resolved, ...cliArgs], { stdio: 'inherit', cwd: TARGET_DIR });
  } catch {
    process.exit(1);
  }
}

function handleAdaptersCommand() {
  const sub = args[1] || 'status';
  if (sub === 'install') {
    const tgtArg = args.find(a => a.startsWith('--target='));
    const targets = tgtArg ? tgtArg.slice('--target='.length).split(',') : ['auto'];
    const installed = installProviderAdapters(TARGET_DIR, targets);
    if (installed.length === 0) {
      console.log(`${YELLOW}No provider directories (.claude, .gemini, .cursor) detected. Pass --target=claude,gemini,cursor or --target=all.${NC}`);
      return;
    }
    for (const item of installed) console.log(`${GREEN}+ Wired ${item.target} adapter:${NC} ${path.relative(TARGET_DIR, item.path)}`);
    return;
  }
  const statuses = getAdapterStatus(TARGET_DIR);
  if (args.includes('--json')) { console.log(JSON.stringify(statuses, null, 2)); return; }
  console.log(`\n${CYAN}${BOLD}PROVIDER ADAPTER STATUS${NC}`);
  for (const st of statuses) {
    const flag = st.wired ? `${GREEN}WIRED${NC}` : (st.exists ? `${YELLOW}PRESENT (UNWIRED)${NC}` : 'NOT PRESENT');
    console.log(`  ${st.target.padEnd(14)} ${flag} (${path.relative(TARGET_DIR, st.path)})`);
  }
  console.log('');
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
        const srcArg = args.find(a => a.startsWith('--source='));
        m.runFrameworkUpdate(TARGET_DIR, {
          checkOnly: args.includes('--check'),
          yes: args.includes('--yes') || args.includes('-y'),
          source: srcArg ? srcArg.slice('--source='.length) : undefined
        }).then(res => { if (res && (res.aborted || res.success === false)) process.exit(1); });
      });
      break;
    case 'auto-update': runLocalOrCliScript('.agents/hooks/session-auto-update.js', args.slice(1)); break;
    case 'advise':
    case 'advisor':
      import('../scripts/interactive-advisor.js').then(m => m.runLifecycleAdvisor(TARGET_DIR, { yes: args.includes('--yes') || args.includes('-y') }));
      break;
    case 'test':
      console.log(`${getHookLabel('sim')} Launching automated test suite (${getZoneName('simBay')})...`);
      try { execFileSync(process.execPath, ['--test'], { stdio: 'inherit', cwd: TARGET_DIR }); } catch { process.exit(1); }
      break;
    case 'theme': printCrewThemeNotice(resolveThemeMode(args.slice(1), { rootDir: TARGET_DIR }), { rootDir: TARGET_DIR }); break;
    case 'demo': runLocalOrCliScript('examples/quickstart-demo.js', args.slice(1)); break;
    case 'guard':
    case 'shield': runLocalOrCliScript('.agents/hooks/pre-tool-shell-guard.js', ['--test']); break;
    case 'circuit:reset': runLocalOrCliScript('.agents/hooks/edit-circuit-breaker.js', ['--reset']); break;
    case 'policy':
    case 'health': runLocalOrCliScript('.agents/hooks/post-edit-policy-check.js', ['--test']); break;
    case 'legal':
    case 'compliance': runLocalOrCliScript('.agents/hooks/post-edit-legal-check.js', args.slice(1).length ? args.slice(1) : ['--test']); break;
    case 'app-store':
    case 'appstore':
    case 'store-check': runLocalOrCliScript('.agents/hooks/app-store-compliance-guard.js', args.slice(1).length ? args.slice(1) : ['--audit', '.']); break;
    case 'style':
    case 'style-check': runLocalOrCliScript('.agents/hooks/pre-commit-style-guard.js', args.slice(1).length ? args.slice(1) : ['--test']); break;
    case 'commit-check':
    case 'commit': runLocalOrCliScript('.agents/hooks/git-commit-guard.js', args.slice(1).length ? args.slice(1) : ['--test']); break;
    case 'scan-skill': runLocalOrCliScript('.agents/hooks/skill-security-scanner.js', args.slice(1)); break;
    case 'cve-check': runLocalOrCliScript('scripts/node-runtime-cve-check.js', args.slice(1)); break;
    case 'hook': runLocalOrCliScript('.agents/hooks/runtime/dispatcher.js', args.slice(1)); break;
    case 'adapters': handleAdaptersCommand(); break;
    case 'cascade': runLocalOrCliScript('.agents/hooks/monorepo-cascade-scope.js', args.slice(1)); break;
    case 'audit-fp': {
      const eventId = args[1];
      if (!eventId || eventId.startsWith('-')) { console.error(`${RED}Usage: stng audit-fp <eventId> [--note "reason"]${NC}`); process.exit(1); }
      const noteIdx = args.indexOf('--note');
      const res = markFalsePositive(eventId, noteIdx !== -1 ? (args[noteIdx + 1] || '') : '', { rootDir: TARGET_DIR });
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
        process.stdout.write(fs.existsSync(auditMd) ? fs.readFileSync(auditMd, 'utf-8') : 'No audit log entries yet.\n');
      }
      break;
    case '--help':
    case '-h':
    case 'help': printHeader(); printUsage(); break;
    default:
      console.error(`${RED}Unknown command: ${command}${NC}`);
      printUsage();
      process.exit(1);
  }
}
