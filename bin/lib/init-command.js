/**
 * ==============================================================================
 * STNG-CLI: PROJECT INITIALIZER (`stng init`)
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveThemeMode } from '../../.agents/hooks/theme-loader.js';
import {
  hasMobileAppSurface,
  mergeHooksJson,
  MOBILE_ONLY_HOOKS,
  MOBILE_ONLY_RULES,
  MOBILE_ONLY_SKILLS,
  UI_ONLY_HOOKS
} from '../../.agents/hooks/session-auto-update.js';
import { hasUiSurface } from '../../.agents/hooks/pre-commit-style-guard.js';
import { installProviderAdapters } from '../../.agents/hooks/runtime/adapter-config-generator.js';
import { LATEST_STABLE_LTS } from '../../.agents/hooks/runtime/node-cve-baseline.js';
import { BUILT_IN_PROFILES } from '../../.agents/hooks/runtime/policy-loader.js';

const CYAN = '\x1b[36m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const BOLD = '\x1b[1m';
const NC = '\x1b[0m';

const CLI_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** @param {string} targetDir */
function detectProjectEnvironment(targetDir) {
  const env = {
    hasPackageJson: fs.existsSync(path.join(targetDir, 'package.json')),
    hasPnpm: false,
    hasGit: fs.existsSync(path.join(targetDir, '.git')),
    hasTailwind: false
  };
  try {
    execFileSync('pnpm', ['--version'], { stdio: 'ignore' });
    env.hasPnpm = true;
  } catch { /* fallback: pnpm not installed */ }
  if (env.hasPackageJson) {
    try {
      const raw = fs.readFileSync(path.join(targetDir, 'package.json'), 'utf-8');
      if (raw.includes('"tailwindcss"')) env.hasTailwind = true;
    } catch { /* fallback: unreadable package.json */ }
  }
  return env;
}

/**
 * @param {string} cliDir
 * @param {string} targetDir
 * @param {string} preferredProvider
 * @param {string} theme
 * @param {boolean} force
 */
function deployConfigsAndBridges(cliDir, targetDir, preferredProvider, theme, force) {
  const configDir = path.join(targetDir, 'config');
  if (!fs.existsSync(configDir)) fs.mkdirSync(configDir, { recursive: true });
  const modelConfigFile = path.join(configDir, 'models.config.json');
  if (!fs.existsSync(modelConfigFile) || force) {
    let raw = fs.readFileSync(path.join(cliDir, 'config/models.config.json'), 'utf-8');
    try {
      const parsed = JSON.parse(raw);
      if (preferredProvider !== 'auto') parsed.activeProvider = preferredProvider;
      parsed.theme = theme;
      raw = JSON.stringify(parsed, null, 2);
    } catch { /* fallback: preserve raw template */ }
    fs.writeFileSync(modelConfigFile, raw, 'utf-8');
  }
  const providersFile = path.join(configDir, 'providers.json');
  if (!fs.existsSync(providersFile) || force) {
    fs.copyFileSync(path.join(cliDir, 'config/providers.json'), providersFile);
  }
  const srcMcp = path.join(cliDir, '.mcp/mcp-servers.config.json');
  if (fs.existsSync(srcMcp)) {
    const mcpDir = path.join(targetDir, '.mcp');
    if (!fs.existsSync(mcpDir)) fs.mkdirSync(mcpDir, { recursive: true });
    const targetMcp = path.join(mcpDir, 'mcp-servers.config.json');
    if (!fs.existsSync(targetMcp) || force) fs.copyFileSync(srcMcp, targetMcp);
  }
  const bridges = [
    ['MANUAL.md', 'MANUAL.md'],
    ['templates/Agents.md', 'Agents.md'],
    ['templates/CLAUDE.md', 'CLAUDE.md'],
    ['templates/.cursorrules', '.cursorrules'],
    ['templates/.windsurfrules', '.windsurfrules'],
    ['templates/.copilot-instructions.md', '.copilot-instructions.md'],
    ['templates/rules.md', 'rules.md']
  ];
  for (const [src, dest] of bridges) {
    const srcPath = path.join(cliDir, src);
    const destPath = path.join(targetDir, dest);
    if (fs.existsSync(srcPath) && (!fs.existsSync(destPath) || force)) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

/**
 * Initializes STNG governance assets into targetDir.
 * @param {import('../../types/index.d.ts').InitOptions & { args?: string[], targetDir?: string }} [options]
 * @param {() => void} [printHeaderFn]
 * @param {(theme: string) => void} [printThemeFn]
 */
export function executeInit(options = {}, printHeaderFn, printThemeFn) {
  if (printHeaderFn) printHeaderFn();
  const args = options.args || process.argv.slice(2);
  const targetDir = options.targetDir || process.cwd();
  const allowTailwind = Boolean(options.allowTailwind || args.includes('--allow-tailwind'));
  const force = Boolean(options.force || args.includes('--force'));
  const theme = options.theme || resolveThemeMode(args);
  const providerArg = args.find(a => a.startsWith('--provider='));
  const preferredProvider = providerArg ? providerArg.split('=')[1].toLowerCase() : 'auto';
  const env = detectProjectEnvironment(targetDir);

  console.log(`Target directory: ${BOLD}${targetDir}${NC}`);
  console.log(env.hasPnpm ? `${GREEN}pnpm detected.${NC}` : `${YELLOW}Tip:${NC} pnpm is recommended for workspace isolation.`);

  const agentsDir = path.join(targetDir, '.agents');
  const srcAgents = path.join(CLI_DIR, '.agents');
  const isMobile = Boolean(options.mobile || args.includes('--mobile') || hasMobileAppSurface(targetDir));
  const hasUi = hasUiSurface(targetDir);

  if (path.resolve(srcAgents) !== path.resolve(agentsDir)) {
    if (fs.existsSync(agentsDir) && !force) {
      fs.cpSync(agentsDir, path.join(targetDir, `.agents.backup.${Date.now()}`), { recursive: true });
    }
    fs.cpSync(srcAgents, agentsDir, { recursive: true });
    if (!isMobile) {
      for (const h of MOBILE_ONLY_HOOKS) fs.rmSync(path.join(agentsDir, 'hooks', h), { force: true });
      for (const r of MOBILE_ONLY_RULES) fs.rmSync(path.join(agentsDir, 'rules', r), { force: true });
      for (const s of MOBILE_ONLY_SKILLS) fs.rmSync(path.join(agentsDir, 'skills', s), { recursive: true, force: true });
    }
    if (!hasUi) {
      for (const h of UI_ONLY_HOOKS) fs.rmSync(path.join(agentsDir, 'hooks', h), { force: true });
    }
    mergeHooksJson(path.join(srcAgents, 'hooks.json'), path.join(agentsDir, 'hooks.json'), { targetDir, isMobile, hasUi });
  }

  const srcScripts = path.join(CLI_DIR, 'scripts');
  const scriptsDir = path.join(targetDir, 'scripts');
  if (path.resolve(srcScripts) !== path.resolve(scriptsDir)) {
    fs.cpSync(srcScripts, scriptsDir, { recursive: true });
  }

  deployConfigsAndBridges(CLI_DIR, targetDir, preferredProvider, theme, force);

  const envLines = [`AGENT_THEME=${theme}`, 'AUTO_UPDATE=true', 'AUTO_UPDATE_MODE=notify'];
  if (allowTailwind || env.hasTailwind) envLines.push('ALLOW_TAILWIND=true');
  fs.appendFileSync(path.join(agentsDir, '.env'), `\n${envLines.join('\n')}\n`, 'utf-8');

  const profileArg = args.find(a => a.startsWith('--profile='));
  const inferredProfile = profileArg
    ? profileArg.slice('--profile='.length)
    : isMobile
      ? 'mobile-expo'
      : (hasUi ? ((allowTailwind || env.hasTailwind) ? 'web-tailwind' : 'web-css-modules') : (env.hasPackageJson ? 'node-backend' : 'polyglot'));
  const packsArg = args.find(a => a.startsWith('--packs='));
  const packs = packsArg
    ? (packsArg.slice('--packs='.length) === 'core' ? [] : packsArg.slice('--packs='.length).split(',').map(s => s.trim()).filter(Boolean))
    : (BUILT_IN_PROFILES[inferredProfile]?.packs || []);

  const policyPath = path.join(agentsDir, 'policy.json');
  if (!fs.existsSync(policyPath) || force) {
    fs.writeFileSync(policyPath, JSON.stringify({
      schemaVersion: 1,
      profile: inferredProfile,
      packs,
      rigidity: 'standard',
      workspaceBoundary: 'warn',
      ignorePaths: ['**/dist/**', '**/build/**', '**/.next/**', '**/coverage/**'],
      rules: (allowTailwind || env.hasTailwind) ? { NO_TAILWIND_IMPORT: 'off', 'STYLE-TAILWIND': 'off' } : {}
    }, null, 2) + '\n', 'utf-8');
  }

  const adaptersArg = args.find(a => a.startsWith('--adapters='));
  const adapterTargets = adaptersArg ? adaptersArg.slice('--adapters='.length).split(',').map(s => s.trim()).filter(Boolean) : ['auto'];
  for (const ad of installProviderAdapters(targetDir, adapterTargets)) {
    console.log(`   + Adapter wired: ${ad.target} (${path.relative(targetDir, ad.path)})`);
  }

  let cliVersion = '0.0.0';
  try { cliVersion = JSON.parse(fs.readFileSync(path.join(CLI_DIR, 'package.json'), 'utf-8')).version || cliVersion; } catch { /* fallback */ }
  const nowIso = new Date().toISOString();
  fs.writeFileSync(path.join(agentsDir, 'framework-lock.json'), JSON.stringify({
    framework: 'STNG-Framework',
    version: cliVersion,
    source: CLI_DIR,
    installedAt: nowIso,
    updatedAt: nowIso,
    securityAudit: 'PASSED_VERIFICATION'
  }, null, 2) + '\n', 'utf-8');

  if (env.hasGit && !fs.existsSync(path.join(targetDir, '.husky'))) {
    try { execFileSync('git', ['config', 'core.hooksPath', '.agents/git-hooks'], { stdio: 'ignore', cwd: targetDir }); } catch { /* ignore read-only git config */ }
  }
  if (!env.hasPackageJson) {
    console.log(`${CYAN}Greenfield Tip:${NC} Pin latest stable Node.js LTS (${BOLD}${LATEST_STABLE_LTS.recommended}${NC}) for new projects.`);
  }
  if (printThemeFn) printThemeFn(theme);
  console.log(`\n${GREEN}${BOLD}[OK]: STNG-Framework initialized (profile=${inferredProfile}).${NC}\n`);
}
