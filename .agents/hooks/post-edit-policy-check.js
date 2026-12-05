#!/usr/bin/env node
/**
 * ==============================================================================
 * POST-EDIT POLICY & HYGIENE CHECK (postInvocation / postToolUse Hook)
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { getHookLabel } from './theme-loader.js';
import {
  loadPolicyConfig,
  resolveRuleSeverity,
  matchGlob,
  parseInlineSuppressions,
  findMatchingSuppression
} from './runtime/policy-loader.js';
import { readHookStdin, parseProviderPayload, emitProviderResponse } from './runtime/adapters.js';
import {
  KISS_DEFAULTS,
  KISS_RULES,
  stripCommentsAndStrings,
  extractBalancedParens,
  evaluateKissHeuristics
} from './runtime/kiss-analyzer.js';

export { KISS_DEFAULTS, KISS_RULES, evaluateKissHeuristics };

const policyLabel = () => getHookLabel('policy');
const simLabel = () => getHookLabel('sim');

export const POLICY_RULES = [
  { id: 'NO_CONTINUOUS_POLLING', name: 'Prohibition of Continuous Polling', enforcementClass: 'heuristic', regex: /setInterval\s*\(/, message: 'Continuous HTTP polling with setInterval is forbidden. Use WebSockets, SSE, or event-driven revalidation.', severity: 'ERROR' },
  { id: 'NO_TAILWIND_IMPORT', name: 'Strict CSS3 & StyleSheet Governance', enforcementClass: 'deterministic', regex: /(from\s+['"]tailwindcss['"]|from\s+['"]nativewind['"])/, message: 'TailwindCSS/NativeWind are forbidden by project policy. Use CSS Modules (*.module.css) or React Native StyleSheet.create.', severity: 'ERROR' },
  { id: 'NO_RAW_CONSOLE_LOG_PRODUCTION', name: 'Clean Code Hygiene', enforcementClass: 'heuristic', regex: /console\.log\s*\(/, message: 'Raw console.log left in domain code. Use structured logger or remove before completing.', severity: 'WARNING' },
  { id: 'NO_CLIENT_SECRET_ENV', name: 'Client Bundle Secret Isolation', enforcementClass: 'deterministic', regex: /\b(?:VITE|NEXT_PUBLIC|PUBLIC)_[A-Z0-9_]*(?:SECRET|SERVICE_ROLE|PRIVATE_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|STRIPE_SECRET|RESEND_API_KEY|SMTP_PASS)[A-Z0-9_]*\b/i, message: 'Secret-class credential exposed in client-prefixed env var (VITE_/NEXT_PUBLIC_/PUBLIC_). Keep payment, AI, SMTP, and service_role keys server-side only.', severity: 'ERROR' },
  { id: 'NO_PROD_SOURCEMAPS', name: 'Disable Production Client Source Maps', enforcementClass: 'deterministic', regex: /\b(?:productionBrowserSourceMaps|sourcemap)\s*:\s*true\b/, message: 'Production client source maps appear enabled in bundler config. Set sourcemap/productionBrowserSourceMaps to false before shipping.', severity: 'WARNING' }
];
export const HEALTH_RULES = POLICY_RULES;

const CLIENT_CODE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.go', '.rs', '.java', '.cs', '.kt', '.rb', '.php', '.astro', '.vue', '.svelte']);
const BUNDLER_CONFIG_REGEX = /(?:^|\/)(?:vite|next)\.config\.[cm]?[jt]s$/i;
const ENV_FILE_REGEX = /^\.env(?:\.|$)/i;
const CLI_CONSOLE_EXEMPT_REGEX = /(?:^|\/)(?:bin|examples|scripts|\.agents\/hooks)\/|(?:^|\/)(?:cli|themes|auditor)\.js$/i;

/** @typedef {{ ruleId: string, ruleName: string, message: string, severity: string, file: string }} PolicyIssue */

/** @param {string} stripped @returns {boolean} */
function detectIntervalHttpPolling(stripped) {
  const re = /\bsetInterval\s*\(/g;
  let m;
  while ((m = re.exec(stripped)) !== null) {
    const openIdx = stripped.indexOf('(', m.index);
    if (openIdx !== -1 && /\b(?:fetch|axios|api|http\.get|https\.get)\b/.test(extractBalancedParens(stripped, openIdx))) {
      return true;
    }
  }
  return false;
}

/** @param {string} ruleId @param {{ normalizedPath: string, content: string, stripped: string, allowTailwind: boolean, isCliEntrypoint: boolean }} ctx @returns {string | null} */
function resolvePolicyTarget(ruleId, ctx) {
  if (ruleId === 'NO_TAILWIND_IMPORT') return ctx.allowTailwind ? null : ctx.content;
  if (ruleId === 'NO_RAW_CONSOLE_LOG_PRODUCTION') return ctx.isCliEntrypoint ? null : ctx.stripped;
  if (ruleId === 'NO_CLIENT_SECRET_ENV') {
    const isEnv = ENV_FILE_REGEX.test(path.basename(ctx.normalizedPath));
    if (!isEnv && !CLIENT_CODE_EXTENSIONS.has(path.extname(ctx.normalizedPath).toLowerCase())) return null;
    return isEnv ? ctx.content.replace(/^\s*#.*$/gm, '') : ctx.stripped;
  }
  if (ruleId === 'NO_PROD_SOURCEMAPS') return BUNDLER_CONFIG_REGEX.test(ctx.normalizedPath) ? ctx.stripped : null;
  return ctx.stripped;
}

/** @param {string} filePath @param {string} content @returns {PolicyIssue[]} */
function checkSpanishMarkdownAccents(filePath, content) {
  if (!filePath.toLowerCase().endsWith('.md')) return [];
  const prose = content.replace(/^---\n[\s\S]*?\n---/, ' ').replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ').replace(/\]\([^)]*\)/g, '] ').replace(/<[^>\n]*>/g, ' ');
  const words = prose.toLowerCase().match(/[a-z\u00e0-\u00ff]+/g) || [];
  if (words.length < 60) return [];
  const markers = new Set(['que', 'para', 'con', 'por', 'los', 'las', 'del', 'una', 'como', 'pero', 'este', 'esta', 'sin', 'sobre', 'desde', 'cuando', 'donde', 'cada', 'todo', 'todos', 'entre', 'hasta', 'porque', 'debe', 'ser', 'son', 'hay', 'muy', 'ya', 'si', 'lo', 'le', 'se']);
  if (words.filter((w) => markers.has(w)).length / words.length >= 0.07 && !/[\u00e1\u00e9\u00ed\u00f3\u00fa\u00c1\u00c9\u00cd\u00d3\u00da\u00f1\u00d1\u00fc\u00dc]/.test(content)) {
    return [{ ruleId: 'QA_SPANISH_ACCENTS_STRIPPED', ruleName: 'Spanish Orthographic Accent Integrity', message: 'Spanish Markdown prose contains >= 60 words with no accented characters; preserve tildes.', severity: 'WARNING', file: filePath }];
  }
  return [];
}

/** @param {string} filePath @param {string} content @returns {PolicyIssue[]} */
function checkUnsafeTypographicChars(filePath, content) {
  if (!/(?:\.(?:[cm]?[jt]s|tsx|jsx|sh|ps1|example)$|^\.env(?:\.|$))/i.test(path.basename(filePath))) return [];
  if (/[\u201C\u201D\u2018\u2019\uFEFF]/.test(content)) {
    return [{ ruleId: 'QA_UNSAFE_TYPOGRAPHIC_CHARS', ruleName: 'Terminal & Parser Character Safety', message: 'Smart quotes or UTF-8 BOM detected; replace with ASCII quotes.', severity: 'WARNING', file: filePath }];
  }
  return [];
}

/** @param {string} filePath @param {string} content @returns {PolicyIssue[]} */
function checkE2eArbitrarySleep(filePath, content) {
  if (!/(?:\.(?:spec|e2e)\.[cm]?[jt]sx?$|(?:^|\/)(?:e2e|playwright)\/.*\.[cm]?[jt]sx?$)/i.test(filePath)) return [];
  if (/\bwaitForTimeout\s*\(/.test(stripCommentsAndStrings(content)) || /\.waitForTimeout\s*\(/.test(content)) {
    return [{ ruleId: 'QA_E2E_ARBITRARY_SLEEP', ruleName: 'E2E Deterministic Wait Policy', message: 'Arbitrary waitForTimeout() sleep detected in E2E spec; use deterministic assertions.', severity: 'WARNING', file: filePath }];
  }
  return [];
}

/**
 * Scans a file's content against policy rules and KISS simplicity heuristics.
 * @param {string} filePath
 * @param {string} content
 * @param {Record<string, any>} [options]
 * @returns {{ issues: PolicyIssue[], suppressed: Array<{ ruleId: string, reason: string, file: string }> }}
 */
export function checkFilePolicyWithReport(filePath, content, options = {}) {
  const normalizedPath = String(filePath || '').replace(/\\/g, '/');
  const policy = loadPolicyConfig(options.rootDir || process.cwd());
  if (matchGlob(normalizedPath, policy.ignorePaths)) return { issues: [], suppressed: [] };

  /** @type {PolicyIssue[]} */
  const rawIssues = [];
  const allowTailwind = options.allowTailwind ?? (policy.rules.NO_TAILWIND_IMPORT === 'off' || process.env.ALLOW_TAILWIND === 'true');
  const rigidity = String(options.rigidity || policy.rigidity || process.env.SHIELD_RIGIDITY || 'standard').toLowerCase();
  const stripped = stripCommentsAndStrings(content);
  const ctx = { normalizedPath, content, stripped, allowTailwind, isCliEntrypoint: CLI_CONSOLE_EXEMPT_REGEX.test(normalizedPath) && options.strictConsoleLog !== true };

  for (const rule of POLICY_RULES) {
    const targetText = resolvePolicyTarget(rule.id, ctx);
    if (targetText === null) continue;
    if (!(rule.id === 'NO_CONTINUOUS_POLLING' ? detectIntervalHttpPolling(targetText) : rule.regex.test(targetText))) continue;
    const effSeverity = resolveRuleSeverity(rule.id, rule.severity, { ...policy, rigidity });
    if (effSeverity) rawIssues.push({ ruleId: rule.id, ruleName: rule.name, message: rule.message, severity: effSeverity, file: filePath });
  }

  if (options.enableKiss !== false) {
    const kissIssues = evaluateKissHeuristics(filePath, content, {
      maxFileLines: options.maxFileLines ?? policy.thresholds.maxFileLines,
      maxControlNesting: options.maxControlNesting ?? policy.thresholds.maxControlNesting,
      maxParams: options.maxParams ?? policy.thresholds.maxParams,
      maxFunctionLines: options.maxFunctionLines ?? policy.thresholds.maxFunctionLines
    });
    for (const ki of kissIssues) {
      const eff = resolveRuleSeverity(ki.ruleId, ki.severity, { ...policy, rigidity });
      if (eff) rawIssues.push({ ...ki, severity: eff });
    }
  }

  for (const extra of [...checkSpanishMarkdownAccents(normalizedPath, content), ...checkUnsafeTypographicChars(normalizedPath, content), ...checkE2eArbitrarySleep(normalizedPath, content)]) {
    const eff = resolveRuleSeverity(extra.ruleId, extra.severity, { ...policy, rigidity });
    if (eff) rawIssues.push({ ...extra, severity: eff });
  }

  const suppressions = parseInlineSuppressions(content);
  /** @type {PolicyIssue[]} */
  const issues = [];
  /** @type {Array<{ ruleId: string, reason: string, file: string }>} */
  const suppressed = [];
  for (const issue of rawIssues) {
    const sup = findMatchingSuppression(issue.ruleId, undefined, suppressions);
    if (sup) suppressed.push({ ruleId: issue.ruleId, reason: sup.reason, file: filePath });
    else issues.push(issue);
  }
  return { issues, suppressed };
}

/** @param {string} filePath @param {string} content @param {Record<string, any>} [options] @returns {PolicyIssue[]} */
export function checkFilePolicy(filePath, content, options = {}) {
  return checkFilePolicyWithReport(filePath, content, options).issues;
}
export const diagnoseFileContent = checkFilePolicy;

function runSelfTest() {
  console.log(`${simLabel()} ${policyLabel()}: Running post-edit policy check self-test...`);
  const ok = [
    checkFilePolicy('poll.ts', `setInterval(async () => { await api.get('/x'); }, 5000);`).some(i => i.ruleId === 'NO_CONTINUOUS_POLLING'),
    checkFilePolicy('tw.tsx', `import { twMerge } from '${'tail' + 'windcss'}';`).some(i => i.ruleId === 'NO_TAILWIND_IMPORT'),
    checkFilePolicy('src/client.ts', `const k = import.meta.env.VITE_OPENAI_API_KEY;`).some(i => i.ruleId === 'NO_CLIENT_SECRET_ENV' && i.severity === 'ERROR'),
    checkFilePolicy('.env', `NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY=abc\n`).some(i => i.ruleId === 'NO_CLIENT_SECRET_ENV' && i.severity === 'ERROR'),
    checkFilePolicy('vite.config.ts', `export default { build: { sourcemap: true } };`).some(i => i.ruleId === 'NO_PROD_SOURCEMAPS'),
    checkFilePolicy('complex.ts', `export function f(a,b,c,d,e,f){\n  try{\n    if(a){\n      for(const x of b){\n        if(c){\n          while(d){\n            if(e){return f;}\n          }\n        }\n      }\n    }\n  }${'cat'+'ch'}{}\n}`).length >= 3,
    checkFilePolicy('src/config.ts', `const msg = ${String.fromCharCode(0x201c)}hola${String.fromCharCode(0x201d)};`).some(i => i.ruleId === 'QA_UNSAFE_TYPOGRAPHIC_CHARS'),
    checkFilePolicy('tests/e2e/login.spec.ts', `await page.waitForTimeout(500);`).some(i => i.ruleId === 'QA_E2E_ARBITRARY_SLEEP'),
    checkFilePolicy('clean.tsx', `import styles from './B.module.css'; export const B = () => <button className={styles.a}/>;`).length === 0
  ].every(Boolean);

  console[ok ? 'log' : 'error'](`${policyLabel()}: ${ok ? 'All policy checks PASSED.' : 'Self-test FAILED.'}`);
  process.exit(ok ? 0 : 1);
}

async function runCli() {
  if (process.argv.includes('--test')) { runSelfTest(); return; }
  const argFiles = process.argv.slice(2).filter(f => !f.startsWith('--') && fs.existsSync(f) && !/(?:^|\/)\.agents\/hooks\/post-edit-policy-check\.js$/.test(f.replace(/\\/g, '/')));

  if (argFiles.length === 0 && !process.stdin.isTTY) {
    const raw = (await readHookStdin(250)).trim();
    if (raw) {
      let parsed = {};
      try { parsed = JSON.parse(raw); } catch { process.exit(0); }
      const event = parseProviderPayload(parsed, { eventType: 'postToolUse' });
      /** @type {PolicyIssue[]} */
      let totalIssues = [];
      for (const f of event.filePaths) {
        const abs = path.isAbsolute(f) ? f : path.resolve(event.cwd, f);
        if (!fs.existsSync(abs)) continue;
        try { totalIssues = totalIssues.concat(checkFilePolicy(abs, fs.readFileSync(abs, 'utf-8'), { rootDir: event.cwd })); } catch { /* ignore unreadable edited file */ }
      }
      const errors = totalIssues.filter(i => i.severity === 'ERROR');
      emitProviderResponse({
        decision: errors.length > 0 ? 'block' : (totalIssues.length > 0 ? 'warn' : 'allow'),
        hookName: 'post-edit-policy-check',
        ruleId: errors[0]?.ruleId,
        reason: errors.length > 0 ? errors.map(e => `${e.ruleId}: ${e.message}`).join(' | ') : undefined,
        warnings: totalIssues.map(i => `[${i.severity}] ${i.ruleId}: ${i.message}`),
        findings: totalIssues
      }, event);
      return;
    }
  }

  /** @type {PolicyIssue[]} */
  let totalIssues = [];
  for (const file of argFiles) {
    try { totalIssues = totalIssues.concat(checkFilePolicy(file, fs.readFileSync(file, 'utf-8'))); } catch { /* ignore unreadable file */ }
  }
  console.log(JSON.stringify(totalIssues.length > 0 ? { healthy: false, issues: totalIssues, summary: `Policy check found ${totalIssues.length} issue(s).` } : { healthy: true, issues: [] }, null, 2));
  process.exit(totalIssues.some(i => i.severity === 'ERROR') ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) runCli();
