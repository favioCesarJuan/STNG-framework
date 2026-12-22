#!/usr/bin/env node
/** Session-Start Auto-Update Hook: defaults to notify mode; auto-applies only when AUTO_UPDATE_MODE=auto after 4-stage quarantine verification. */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getHookLabel } from './theme-loader.js';
import { evaluateSecurity } from './pre-tool-shell-guard.js';
import { verifySkillIntegrity } from './skill-security-scanner.js';
import { appendAuditLog } from './audit-log-writer.js';
import { hasUiSurface } from './pre-commit-style-guard.js';
import { evaluateNodeRuntimePolicy } from './runtime/node-cve-baseline.js';
import { verifyIntegrityManifest, buildIntegrityManifest } from './runtime/update-verifier.js';
import { readHookStdin, parseProviderPayload, emitProviderResponse } from './runtime/adapters.js';

export const DEFAULT_COOLDOWN_MS = 6 * 60 * 60 * 1000;
export const MOBILE_ONLY_HOOKS = new Set(['app-store-compliance-guard.js']);
export const MOBILE_ONLY_RULES = new Set(['app-store-compliance-protocol.md']);
export const MOBILE_ONLY_SKILLS = new Set(['app-store-compliance']);
export const UI_ONLY_HOOKS = new Set(['pre-commit-style-guard.js']);
export const WEB_CSS_ONLY_HOOKS = new Set(['post-edit-css-support.js']);
export const WEB_CSS_ONLY_SKILLS = new Set(['css-crossbrowser-caniuse']);

const WEB_CSS_EXT_RE = /\.(?:css|scss|sass|less|astro|vue|svelte)$/i;
const WEB_CSS_SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.astro', '.expo', 'coverage', '.agents', '.audit-runs', '.studio-runs', 'audits', '.turbo', '.vercel', 'android', 'ios']);

/** @param {string} [rootDir] @returns {boolean} */
export function hasWebCssSurface(rootDir = process.cwd()) {
  /** @param {string} d @param {number} depth @returns {boolean} */
  function walk(d, depth) {
    if (depth > 5) return false;
    try { return fs.readdirSync(d, { withFileTypes: true }).some(e => !WEB_CSS_SKIP.has(e.name) && !e.name.startsWith('.agents.backup') && (e.isDirectory() ? !(e.name === 'mobile' && path.basename(d) === 'apps') && walk(path.join(d, e.name), depth + 1) : WEB_CSS_EXT_RE.test(e.name))); } catch { /* fallback: unreadable dir */ return false; }
  }
  return walk(path.resolve(rootDir), 0);
}

const updaterLabel = () => getHookLabel('updater');
const simLabel = () => getHookLabel('sim');

/**
 * @typedef {{ checkOnly?: boolean, force?: boolean, apply?: boolean, source?: string | null, cooldownMs?: number, quiet?: boolean, framework?: string }} AutoUpdateOptions
 * @typedef {{ framework: string, source: string, isLocal: boolean }} AutoUpdateSource
 * @typedef {{ status: string, framework: string, currentVersion: string, upstreamVersion: string | null, source: string | null, updated: boolean, backupDir?: string, reason?: string, error?: string, missingHooks?: string[] }} AutoUpdateResult
 */

/** @param {string} [a] @param {string} [b] @returns {-1 | 0 | 1} */
export function compareSemver(a = '0.0.0', b = '0.0.0') {
  const pa = String(a).replace(/^v/i, '').split(/[-+]/)[0].split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/i, '').split(/[-+]/)[0].split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

/** @param {string} filePath @returns {Record<string, any> | null} */
function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch { /* fallback: invalid JSON treated as absent */
    return null;
  }
}

/** @param {string} val @returns {boolean} */
function isRemoteUrl(val) {
  return /^(https?:\/\/|ssh:\/\/|git@)[^\s]+$/i.test(String(val || '').trim());
}

/** @param {string} root @returns {{ autoUpdate: boolean, mode: string, cooldownMs: number, source: string | null, appStoreCompliance: boolean }} */
function readAutoUpdateConfig(root) {
  /** @type {Record<string, string>} */
  const envMap = {};
  const dotEnv = path.join(root, '.agents', '.env');
  if (fs.existsSync(dotEnv)) {
    try {
      for (const line of fs.readFileSync(dotEnv, 'utf-8').split(/\r?\n/)) {
        const t = line.trim();
        if (!t || t.startsWith('#')) continue;
        const eq = t.indexOf('=');
        if (eq > 0) envMap[t.slice(0, eq).trim()] = t.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      }
    } catch { /* fallback: unreadable .agents/.env */ }
  }
  const getVal = (/** @type {string} */ k) => process.env[k] ?? envMap[k];
  const autoRaw = String(getVal('AUTO_UPDATE') ?? 'true').toLowerCase();
  const mode = String(getVal('AUTO_UPDATE_MODE') || 'notify').toLowerCase();
  const parsedCd = parseInt(String(getVal('AUTO_UPDATE_COOLDOWN_MS') || ''), 10);
  return {
    autoUpdate: !['false', '0', 'off', 'no'].includes(autoRaw),
    mode: mode === 'auto' ? 'auto' : 'notify',
    cooldownMs: Number.isFinite(parsedCd) && parsedCd >= 0 ? parsedCd : DEFAULT_COOLDOWN_MS,
    source: getVal('FRAMEWORK_UPDATE_SOURCE') || null,
    appStoreCompliance: String(getVal('APP_STORE_COMPLIANCE') || '').toLowerCase() === 'true'
  };
}

/** @param {string} d @returns {boolean} */
function isMobileDir(d) {
  if (['ios', 'android', 'Info.plist', 'AndroidManifest.xml', 'eas.json', 'app.config.js', 'app.config.ts', 'capacitor.config.ts', 'capacitor.config.js', 'capacitor.config.json'].some(f => fs.existsSync(path.join(d, f)))) return true;
  if (readJsonSafe(path.join(d, 'app.json'))?.expo) return true;
  const pkg = readJsonSafe(path.join(d, 'package.json'));
  const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
  if ('expo' in deps || 'react-native' in deps) return true;
  const pub = path.join(d, 'pubspec.yaml');
  return fs.existsSync(pub) && /\bflutter\s*:/m.test(fs.readFileSync(pub, 'utf-8'));
}

/** @param {string} [rootDir] @returns {boolean} */
export function hasMobileAppSurface(rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  if (process.env.APP_STORE_COMPLIANCE === 'true' || readAutoUpdateConfig(root).appStoreCompliance) return true;
  if (isMobileDir(root)) return true;
  for (const parent of ['apps', 'packages']) {
    const pDir = path.join(root, parent);
    if (!fs.existsSync(pDir) || !fs.statSync(pDir).isDirectory()) continue;
    for (const ent of fs.readdirSync(pDir, { withFileTypes: true })) {
      if (ent.isDirectory() && isMobileDir(path.join(pDir, ent.name))) return true;
    }
  }
  return false;
}

/** @param {string} root @returns {{ framework: string, version: string, source: string | null, installedAt: string | null, pinnedTag: string | null }} */
function detectLockInfo(root) {
  const lock = readJsonSafe(path.join(root, '.agents', 'framework-lock.json'));
  if (lock) {
    return {
      framework: String(lock.framework || 'STNG-Framework'),
      version: String(lock.version || '1.0.0'),
      source: lock.source ? String(lock.source) : null,
      installedAt: lock.installedAt ? String(lock.installedAt) : null,
      pinnedTag: lock.pinnedTag ? String(lock.pinnedTag) : null
    };
  }
  const isIss = fs.existsSync(path.join(root, '.agents', 'project-context.json')) || fs.existsSync(path.join(root, 'src', 'cli.js'));
  return { framework: isIss ? 'ISS-Enterprise' : 'STNG-Framework', version: '1.0.0', source: null, installedAt: null, pinnedTag: null };
}

/**
 * Resolves the best available update source (local workspace repo first, then GitHub).
 * @param {string} targetDir
 * @param {{ framework?: string, source?: string | null }} [lockInfo]
 * @param {{ source?: string | null, framework?: string, envSource?: string | null }} [options]
 * @returns {AutoUpdateSource}
 */
export function resolveUpdateSource(targetDir, lockInfo = {}, options = {}) {
  const root = path.resolve(targetDir);
  const framework = options.framework || lockInfo.framework || 'STNG-Framework';
  const expectedPkg = /iss/i.test(framework) ? 'iss-enterprise' : 'stng-framework';
  const explicit = options.source || options.envSource || (lockInfo.source && (isRemoteUrl(lockInfo.source) || fs.existsSync(lockInfo.source)) ? lockInfo.source : null);
  if (explicit) {
    const remote = isRemoteUrl(explicit);
    return { framework, source: remote ? explicit : path.resolve(explicit), isLocal: !remote };
  }
  const parent = path.dirname(root);
  const siblingNames = expectedPkg === 'iss-enterprise' ? ['ISS-Enterprise', 'iss-enterprise'] : ['STNG-framework', 'STNG-Framework', 'stng-framework'];
  for (const name of siblingNames) {
    const cand = path.join(parent, name);
    const pkg = readJsonSafe(path.join(cand, 'package.json'));
    if (pkg && pkg.name === expectedPkg) return { framework, source: cand, isLocal: true };
  }
  const repoUrl = expectedPkg === 'iss-enterprise' ? 'https://github.com/favioCesarJuan/ISS-Enterprise.git' : 'https://github.com/favioCesarJuan/STNG-framework.git';
  return { framework, source: repoUrl, isLocal: false };
}

/**
 * Smart-merges canonical hooks from upstream hooks.json into target hooks.json.
 * @param {string} srcHooksPath
 * @param {string} destHooksPath
 * @param {{ targetDir?: string, isMobile?: boolean, hasUi?: boolean, hasWebCss?: boolean }} [options]
 * @returns {boolean}
 */
export function mergeHooksJson(srcHooksPath, destHooksPath, options = {}) {
  const src = readJsonSafe(srcHooksPath);
  if (!src || !Array.isArray(src.hooks)) return false;
  const targetDir = options.targetDir || path.dirname(path.dirname(path.resolve(destHooksPath)));
  const isMobile = typeof options.isMobile === 'boolean' ? options.isMobile : hasMobileAppSurface(targetDir);
  const hasUi = typeof options.hasUi === 'boolean' ? options.hasUi : hasUiSurface(targetDir);
  const hasWebCss = typeof options.hasWebCss === 'boolean' ? options.hasWebCss : hasWebCssSurface(targetDir);
  const canonicalHooks = src.hooks.filter((/** @type {any} */ h) => h && (h.when !== 'mobile' || isMobile) && (h.when !== 'ui' || hasUi) && (h.when !== 'web-css' || hasWebCss));
  if (!fs.existsSync(destHooksPath)) {
    fs.mkdirSync(path.dirname(destHooksPath), { recursive: true });
    fs.writeFileSync(destHooksPath, JSON.stringify({ ...src, hooks: canonicalHooks }, null, 2) + '\n', 'utf-8');
    return true;
  }
  const dest = readJsonSafe(destHooksPath);
  if (!dest || !Array.isArray(dest.hooks) || 'executionModel' in dest) return false;
  const isStng = dest.hooks.every((/** @type {any} */ h) => h && typeof h === 'object' && ('event' in h || 'path' in h) && !('module' in h && !('path' in h)));
  if (!isStng) return false;

  const srcNames = new Set(src.hooks.map((/** @type {any} */ h) => h && h.name).filter(Boolean));
  const customHooks = dest.hooks.filter((/** @type {any} */ h) => h && h.name && !srcNames.has(h.name));
  fs.writeFileSync(destHooksPath, JSON.stringify({ ...src, theme: dest.theme || src.theme, engine: dest.engine || src.engine, hooks: [...canonicalHooks, ...customHooks] }, null, 2) + '\n', 'utf-8');
  return true;
}

/** @param {string} quarantinedDir @returns {{ passed: boolean, reason?: string }} */
function runUpdateVerification(quarantinedDir) {
  if (fs.existsSync(path.join(quarantinedDir, '.agents', 'integrity-manifest.json'))) {
    const manifestCheck = verifyIntegrityManifest(quarantinedDir);
    if (!manifestCheck.passed) return { passed: false, reason: manifestCheck.reason };
  }

  try {
    for (const f of fs.readdirSync(quarantinedDir, { recursive: true })) {
      const rel = f.toString().replace(/\\/g, '/');
      if (/^(?:node_modules|\.git|test|examples)\//.test(rel) || rel.endsWith('pre-tool-shell-guard.js') || rel.endsWith('shell-analyzer.js')) continue;
      const full = path.join(quarantinedDir, rel);
      if (!fs.existsSync(full) || !fs.statSync(full).isFile() || (!full.endsWith('.js') && !full.endsWith('.sh'))) continue;
      const raw = fs.readFileSync(full, 'utf-8');
      const cmd = full.endsWith('.sh') ? raw.split(/\r?\n/).filter(l => !l.trim().startsWith('#')).join('\n') : raw;
      const verdict = evaluateSecurity({ tool: 'run_command', args: { CommandLine: cmd } });
      if (!verdict.allowed) return { passed: false, reason: verdict.reason || 'Blocked by shell/path guard.' };
    }
  } catch (err) {
    return { passed: false, reason: err instanceof Error ? err.message : String(err) };
  }

  const semRule = fs.existsSync(path.join(quarantinedDir, '.semgrep.yml')) ? path.join(quarantinedDir, '.semgrep.yml') : path.join(quarantinedDir, '.agents/rules/semgrep-governance.yml');
  if (fs.existsSync(semRule) && spawnSync('which', ['semgrep'], { encoding: 'utf-8' }).status === 0) {
    const sem = spawnSync('semgrep', ['scan', '--config', semRule, '--error', '--disable-version-check', '--metrics=off', quarantinedDir], { encoding: 'utf-8', timeout: 15000 });
    if (sem.status !== 0) return { passed: false, reason: 'Semgrep AST scan reported blocking findings.' };
  }

  const skillsDir = path.join(quarantinedDir, '.agents', 'skills');
  if (fs.existsSync(skillsDir)) {
    for (const entry of fs.readdirSync(skillsDir)) {
      const sp = path.join(skillsDir, entry);
      if (!fs.statSync(sp).isDirectory()) continue;
      const res = verifySkillIntegrity(sp, { minScore: 85 });
      if (!res.passed || res.score < 85) return { passed: false, reason: `Skill '${entry}' failed integrity score (${res.score}/100).` };
    }
  }

  const nodeAudit = evaluateNodeRuntimePolicy({ label: updaterLabel() });
  if (!nodeAudit.ok) return { passed: false, reason: nodeAudit.findings[0] || `Host Node.js runtime (${process.version}) is below CVE baseline.` };
  return { passed: true };
}

/** @param {string} source @param {string} quarantineDir @param {string | null} [pinnedTag] @returns {boolean} */
function stageUpstreamToQuarantine(source, quarantineDir, pinnedTag = null) {
  try {
    if (isRemoteUrl(source)) {
      if (source.startsWith('-')) return false;
      const gitArgs = ['clone', '--depth', '1'];
      if (pinnedTag) gitArgs.push('--branch', pinnedTag);
      gitArgs.push('--', source, quarantineDir);
      execFileSync('git', gitArgs, { stdio: 'ignore', timeout: 10000 });
      return true;
    }
    if (!fs.existsSync(source) || !fs.statSync(source).isDirectory()) return false;
    fs.cpSync(source, quarantineDir, {
      recursive: true,
      filter: (s) => !['node_modules', '.git'].includes(path.basename(s)) && !path.basename(s).startsWith('.agents.backup.') && !path.basename(s).startsWith('.tmp-')
    });
    return true;
  } catch { /* fallback: offline or inaccessible upstream source */
    return false;
  }
}

/** @param {string} root @param {string} quarantineDir @returns {string[]} */
function findMissingCanonicalHooks(root, quarantineDir) {
  const srcHooks = readJsonSafe(path.join(quarantineDir, '.agents', 'hooks.json'));
  if (!srcHooks || !Array.isArray(srcHooks.hooks)) return [];
  const isMobile = hasMobileAppSurface(root);
  const hasUi = hasUiSurface(root);
  const hasWebCss = hasWebCssSurface(root);
  /** @type {string[]} */
  const missing = [];
  for (const h of srcHooks.hooks) {
    if (!h || !h.path || (h.when === 'mobile' && !isMobile) || (h.when === 'ui' && !hasUi) || (h.when === 'web-css' && !hasWebCss)) continue;
    const base = path.basename(String(h.path));
    if (!fs.existsSync(path.join(root, '.agents', 'hooks', base))) missing.push(base);
  }
  return missing;
}

/** @param {string} root @param {Record<string, any>} state */
function saveUpdateState(root, state) {
  const statePath = path.join(root, '.agents', '.update_check_state.json');
  try {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n', 'utf-8');
  } catch { /* fallback: read-only target or missing permission */ }
}

/** @param {string} root @param {string} quarantineDir @param {{ framework: string, currentVersion: string, upstreamVersion: string, sourceInfo: AutoUpdateSource, installedAt: string | null, pinnedTag: string | null }} meta @returns {AutoUpdateResult} */
function applyQuarantinedUpdate(root, quarantineDir, meta) {
  const localAgents = path.join(root, '.agents');
  const backupDir = path.join(root, `.agents.backup.${Date.now()}`);
  const isMobile = hasMobileAppSurface(root);
  const hasUi = hasUiSurface(root);
  const hasWebCss = hasWebCssSurface(root);
  if (fs.existsSync(localAgents)) fs.cpSync(localAgents, backupDir, { recursive: true });
  for (const comp of ['hooks', 'rules', 'roles', 'git-hooks']) {
    const src = path.join(quarantineDir, '.agents', comp);
    if (fs.existsSync(src)) fs.cpSync(src, path.join(localAgents, comp), { recursive: true, filter: s => !(comp === 'hooks' && !isMobile && MOBILE_ONLY_HOOKS.has(path.basename(s))) && !(comp === 'hooks' && !hasUi && UI_ONLY_HOOKS.has(path.basename(s))) && !(comp === 'hooks' && !hasWebCss && WEB_CSS_ONLY_HOOKS.has(path.basename(s))) && !(comp === 'rules' && !isMobile && MOBILE_ONLY_RULES.has(path.basename(s))) });
  }
  const srcSkills = path.join(quarantineDir, '.agents', 'skills');
  if (fs.existsSync(srcSkills)) {
    fs.mkdirSync(path.join(localAgents, 'skills'), { recursive: true });
    for (const sd of fs.readdirSync(srcSkills)) {
      const srcDir = path.join(srcSkills, sd);
      if ((isMobile || !MOBILE_ONLY_SKILLS.has(sd)) && (hasWebCss || !WEB_CSS_ONLY_SKILLS.has(sd)) && fs.statSync(srcDir).isDirectory()) fs.cpSync(srcDir, path.join(localAgents, 'skills', sd), { recursive: true });
    }
  }
  mergeHooksJson(path.join(quarantineDir, '.agents', 'hooks.json'), path.join(localAgents, 'hooks.json'), { targetDir: root, isMobile, hasUi, hasWebCss });
  const lockData = { framework: meta.framework, version: meta.upstreamVersion, pinnedTag: meta.pinnedTag || undefined, source: meta.sourceInfo.isLocal ? meta.sourceInfo.source : undefined, updatedAt: new Date().toISOString(), installedAt: meta.installedAt || new Date().toISOString(), securityAudit: 'PASSED_VERIFICATION', autoUpdated: true };
  fs.writeFileSync(path.join(localAgents, 'framework-lock.json'), JSON.stringify(lockData, null, 2) + '\n', 'utf-8');
  try {
    for (const h of ['pre-tool-shell-guard.js', 'post-edit-policy-check.js', 'post-edit-legal-check.js', ...(isMobile ? ['app-store-compliance-guard.js'] : []), ...(hasUi ? ['pre-commit-style-guard.js'] : []), ...(hasWebCss ? ['post-edit-css-support.js'] : [])]) {
      const hp = path.join(localAgents, 'hooks', h);
      if (fs.existsSync(hp)) execFileSync(process.execPath, [hp, '--test'], { stdio: 'ignore' });
    }
    try { appendAuditLog({ event: 'auto_update_applied', mission: `Updated ${meta.framework} ${meta.currentVersion} -> ${meta.upstreamVersion}`, healthStatus: 'HEALTHY', securityStatus: 'SECURE', details: `Source: ${meta.sourceInfo.source}` }, { rootDir: root }); } catch { /* fallback: audit log write skipped */ }
    return { status: 'updated', framework: meta.framework, currentVersion: meta.currentVersion, upstreamVersion: meta.upstreamVersion, source: meta.sourceInfo.source, updated: true, backupDir };
  } catch (err) {
    if (fs.existsSync(backupDir)) { fs.rmSync(localAgents, { recursive: true, force: true }); fs.cpSync(backupDir, localAgents, { recursive: true }); }
    return { status: 'rollback', framework: meta.framework, currentVersion: meta.currentVersion, upstreamVersion: meta.upstreamVersion, source: meta.sourceInfo.source, updated: false, backupDir, error: err instanceof Error ? err.message : String(err) };
  }
}

/** @param {string} [targetDir] @param {AutoUpdateOptions} [options] @returns {AutoUpdateResult} */
export function checkAndAutoUpdate(targetDir = process.cwd(), options = {}) {
  const root = path.resolve(targetDir);
  const cfg = readAutoUpdateConfig(root);
  const lockInfo = detectLockInfo(root);
  const sourceInfo = resolveUpdateSource(root, lockInfo, { source: options.source, envSource: cfg.source, framework: options.framework });
  const targetPkg = readJsonSafe(path.join(root, 'package.json'));
  if (targetPkg && (targetPkg.name === 'iss-enterprise' || targetPkg.name === 'stng-framework')) return { status: 'self_repo', framework: lockInfo.framework, currentVersion: String(targetPkg.version || lockInfo.version), upstreamVersion: String(targetPkg.version || lockInfo.version), source: sourceInfo.source, updated: false };
  if (!cfg.autoUpdate && !options.force && !options.checkOnly) return { status: 'disabled', framework: lockInfo.framework, currentVersion: lockInfo.version, upstreamVersion: null, source: sourceInfo.source, updated: false };
  const cooldownMs = options.cooldownMs ?? cfg.cooldownMs;
  const state = readJsonSafe(path.join(root, '.agents', '.update_check_state.json'));
  if (!options.force && !options.checkOnly && state && typeof state.lastCheckedAt === 'number' && (Date.now() - state.lastCheckedAt) < cooldownMs) return { status: 'cooldown_active', framework: lockInfo.framework, currentVersion: lockInfo.version, upstreamVersion: state.upstreamVersion || null, source: sourceInfo.source, updated: false };

  const quarantineDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gov-autoupdate-'));
  try {
    if (!stageUpstreamToQuarantine(sourceInfo.source, quarantineDir, lockInfo.pinnedTag)) return { status: 'offline_skipped', framework: lockInfo.framework, currentVersion: lockInfo.version, upstreamVersion: null, source: sourceInfo.source, updated: false };
    const upstreamVersion = String(readJsonSafe(path.join(quarantineDir, 'package.json'))?.version || '0.0.0');
    const missingHooks = findMissingCanonicalHooks(root, quarantineDir);
    if (!(compareSemver(upstreamVersion, lockInfo.version) > 0 || missingHooks.length > 0)) {
      if (!options.checkOnly) saveUpdateState(root, { lastCheckedAt: Date.now(), lastStatus: 'up_to_date', currentVersion: lockInfo.version, upstreamVersion });
      return { status: 'up_to_date', framework: lockInfo.framework, currentVersion: lockInfo.version, upstreamVersion, source: sourceInfo.source, updated: false, missingHooks: [] };
    }
    if (options.checkOnly || (cfg.mode === 'notify' && !options.apply)) {
      if (!options.checkOnly) saveUpdateState(root, { lastCheckedAt: Date.now(), lastStatus: 'update_available', currentVersion: lockInfo.version, upstreamVersion });
      return { status: 'update_available', framework: lockInfo.framework, currentVersion: lockInfo.version, upstreamVersion, source: sourceInfo.source, updated: false, missingHooks };
    }
    const gate = runUpdateVerification(quarantineDir);
    if (!gate.passed) {
      try { appendAuditLog({ event: 'auto_update_blocked', mission: `Blocked unsafe update ${lockInfo.version} -> ${upstreamVersion}`, healthStatus: 'WARNING', securityStatus: 'BLOCKED', details: gate.reason || 'Verification failed' }, { rootDir: root }); } catch { /* fallback: audit log skipped */ }
      saveUpdateState(root, { lastCheckedAt: Date.now(), lastStatus: 'blocked', currentVersion: lockInfo.version, upstreamVersion });
      return { status: 'blocked', framework: lockInfo.framework, currentVersion: lockInfo.version, upstreamVersion, source: sourceInfo.source, updated: false, reason: 'INTEGRITY_OR_SECURITY_FAILED', error: gate.reason };
    }
    const applied = applyQuarantinedUpdate(root, quarantineDir, { framework: lockInfo.framework, currentVersion: lockInfo.version, upstreamVersion, sourceInfo, installedAt: lockInfo.installedAt, pinnedTag: lockInfo.pinnedTag });
    saveUpdateState(root, { lastCheckedAt: Date.now(), lastStatus: applied.status, currentVersion: applied.updated ? upstreamVersion : lockInfo.version, upstreamVersion });
    return { ...applied, missingHooks };
  } finally { fs.rmSync(quarantineDir, { recursive: true, force: true }); }
}

function runSelfTest() {
  console.log(`${simLabel()} ${updaterLabel()}: Running session auto-update self-test...`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stng-autoupdate-self-'));
  try {
    const up = path.join(tmp, 'upstream'); const tgt = path.join(tmp, 'target');
    fs.mkdirSync(path.join(up, '.agents/hooks'), { recursive: true });
    fs.mkdirSync(path.join(up, '.agents/skills/legal-and-compliance-guardrails'), { recursive: true });
    fs.mkdirSync(path.join(tgt, '.agents/hooks'), { recursive: true });
    fs.writeFileSync(path.join(up, 'package.json'), JSON.stringify({ name: 'stng-framework', version: '2.6.0' }));
    fs.writeFileSync(path.join(up, '.agents/hooks.json'), JSON.stringify({ version: '2.0.0', theme: 'standard', hooks: [{ event: 'sessionStart', name: 'session-auto-update', path: './.agents/hooks/session-auto-update.js' }] }));
    fs.writeFileSync(path.join(up, '.agents/hooks/pre-tool-shell-guard.js'), 'if (process.argv.includes("--test")) process.exit(0);\n');
    fs.writeFileSync(path.join(up, '.agents/skills/legal-and-compliance-guardrails/SKILL.md'), '---\nname: legal-and-compliance-guardrails\n---\n# Clean\n');
    fs.writeFileSync(path.join(up, '.agents/integrity-manifest.json'), JSON.stringify(buildIntegrityManifest(up), null, 2));
    fs.writeFileSync(path.join(tgt, '.agents/framework-lock.json'), JSON.stringify({ framework: 'STNG-Framework', version: '2.5.0' }));

    const notifyRes = checkAndAutoUpdate(tgt, { source: up });
    const applyRes = checkAndAutoUpdate(tgt, { source: up, force: true, apply: true });
    fs.writeFileSync(path.join(up, '.agents/hooks/pre-tool-shell-guard.js'), '// tampered without updating manifest\n');
    fs.writeFileSync(path.join(up, 'package.json'), JSON.stringify({ name: 'stng-framework', version: '2.7.0' }));
    const tamperedRes = checkAndAutoUpdate(tgt, { source: up, force: true, apply: true });

    const ok = notifyRes.status === 'update_available' && applyRes.status === 'updated' && tamperedRes.status === 'blocked';
    if (!ok) { console.error(`${updaterLabel()}: Self-test assertion failed.`, { notifyRes, applyRes, tamperedRes }); process.exit(1); }
    console.log(`${updaterLabel()}: All session update verification checks PASSED.`);
    process.exit(0);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

async function runCli() {
  const args = process.argv.slice(2);
  if (args.includes('--test')) { runSelfTest(); return; }
  if (args.length === 0) {
    const raw = await readHookStdin(150);
    if (raw.trim().startsWith('{')) {
      try {
        const payload = JSON.parse(raw);
        if (payload && ('hookEventName' in payload || 'hook_event_name' in payload || 'cwd' in payload || 'workspacePaths' in payload || 'workspace_roots' in payload)) {
          const event = parseProviderPayload(payload, { eventType: 'sessionStart' });
          const res = checkAndAutoUpdate(event.cwd, { quiet: true });
          const msg = res.status === 'updated' ? `${updaterLabel()}: Updated ${res.framework} (${res.currentVersion} -> ${res.upstreamVersion}).` : res.status === 'update_available' ? `${updaterLabel()}: Update available (${res.currentVersion} -> ${res.upstreamVersion}). Run \`stng update\`.` : (res.status === 'blocked' || res.status === 'rollback') ? `${updaterLabel()}: Update ${res.status} (${res.reason || res.error || 'security'}).` : '';
          emitProviderResponse({ decision: 'allow', hookName: 'session-auto-update', systemMessage: msg || undefined }, event);
          return;
        }
      } catch { /* fallback: non-JSON stdin treated as CLI mode */ }
    }
  }
  const srcArg = args.find(a => a.startsWith('--source='));
  const res = checkAndAutoUpdate(args.find(a => !a.startsWith('-')) || process.cwd(), { checkOnly: args.includes('--check'), force: args.includes('--force'), apply: args.includes('--apply'), source: srcArg ? srcArg.slice('--source='.length) : undefined });
  if (args.includes('--json')) console.log(JSON.stringify(res, null, 2));
  else if (res.status === 'updated') console.log(`${updaterLabel()}: Updated ${res.framework} (${res.currentVersion} -> ${res.upstreamVersion}).`);
  else if (res.status === 'update_available') console.log(`${updaterLabel()}: Update available for ${res.framework}: ${res.currentVersion} -> ${res.upstreamVersion}.`);
  else console.log(`${updaterLabel()}: Status=${res.status} (${res.framework} v${res.currentVersion}).`);
  process.exit(res.status === 'blocked' || res.status === 'rollback' ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) runCli();
