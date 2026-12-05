#!/usr/bin/env node
/**
 * ==============================================================================
 * AUDIT LOG WRITER (Immutable Multi-Agent Governance Ledger)
 * ==============================================================================
 * Appends structured execution records atomically to .agents/audit_log.jsonl,
 * maintains .agents/audit_log.json (retrocompat) and .agents/audit_log.md,
 * and supports stdin invocation as a postInvocation / postToolUse hook.
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  loadThemeConfig,
  formatMissionClock,
  computeMissionDateCode,
  getHookLabel
} from './theme-loader.js';
import { readHookStdin, parseProviderPayload, emitProviderResponse } from './runtime/adapters.js';

export { formatMissionClock, computeMissionDateCode };

export const SPEC_AUDIT_EVENTS = {
  SPEC_DRAFTED: 'spec_drafted',
  COLD_REVIEW_ABORT: 'cold_review_abort',
  COLD_REVIEW_PASS: 'cold_review_pass',
  SPEC_APPROVED: 'spec_approved'
};

/**
 * @typedef {import('./theme-loader.js').ThemeOptions} ThemeOptions
 * @typedef {{
 *   specId?: string|null,
 *   gate?: string|null,
 *   verdict?: string|null,
 *   reviewerModel?: string|null,
 *   crossModel?: boolean
 * }} SpecAuditMeta
 * @typedef {{
 *   markedAt: string,
 *   note: string
 * }} FalsePositiveMeta
 * @typedef {{
 *   from?: string,
 *   to?: string,
 *   event?: string,
 *   mission?: string,
 *   healthStatus?: string,
 *   securityStatus?: string,
 *   details?: string,
 *   filesTouched?: string[],
 *   specMeta?: SpecAuditMeta,
 *   hookName?: string,
 *   adapter?: string,
 *   agentId?: string|null,
 *   sessionId?: string|null,
 *   toolName?: string,
 *   ruleId?: string|null,
 *   decision?: 'allow'|'warn'|'block',
 *   durationMs?: number,
 *   override?: string|null
 * }} AuditEntryInput
 * @typedef {{
 *   id: string,
 *   epochMs: number,
 *   timestamp: string,
 *   from: string,
 *   to: string,
 *   event: string,
 *   mission: string,
 *   healthStatus: string,
 *   securityStatus: string,
 *   details: string,
 *   filesTouched: string[],
 *   missionClock?: string,
 *   specMeta?: SpecAuditMeta,
 *   hookName?: string,
 *   adapter?: string,
 *   agentId?: string|null,
 *   sessionId?: string|null,
 *   toolName?: string,
 *   ruleId?: string|null,
 *   decision?: 'allow'|'warn'|'block',
 *   durationMs?: number,
 *   override?: string|null,
 *   falsePositive?: FalsePositiveMeta
 * }} AuditLogRecord
 */

/** @param {Date} [date] @param {ThemeOptions} [options] @returns {string} */
export function formatAuditTimestamp(date = new Date(), options = {}) {
  return formatMissionClock(date, options);
}

/** @param {string} jsonlPath @param {Map<string, AuditLogRecord>} byId */
function mergeJsonlIntoMap(jsonlPath, byId) {
  if (!fs.existsSync(jsonlPath)) return;
  try {
    for (const line of fs.readFileSync(jsonlPath, 'utf-8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && parsed.id) byId.set(String(parsed.id), parsed);
      } catch { /* skip partial/corrupted JSONL line */ }
    }
  } catch { /* ignore unreadable JSONL */ }
}

/** @param {string} jsonPath @param {Map<string, AuditLogRecord>} byId */
function mergeLegacyJsonIntoMap(jsonPath, byId) {
  if (!fs.existsSync(jsonPath)) return;
  try {
    const legacy = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
    if (!Array.isArray(legacy)) return;
    for (const item of legacy) {
      if (!item || !item.id) continue;
      byId.set(String(item.id), item);
    }
  } catch { /* ignore malformed legacy audit_log.json */ }
}

/** @param {string} fpPath @param {Map<string, AuditLogRecord>} byId */
function applyFalsePositives(fpPath, byId) {
  if (!fs.existsSync(fpPath)) return;
  try {
    const fpMap = JSON.parse(fs.readFileSync(fpPath, 'utf-8'));
    for (const [id, meta] of Object.entries(fpMap || {})) {
      const rec = byId.get(id);
      if (!rec || !meta || typeof meta !== 'object') continue;
      rec.falsePositive = /** @type {FalsePositiveMeta} */ (meta);
    }
  } catch { /* ignore malformed false positives file */ }
}

/**
 * Reads audit log entries from `.agents/audit_log.jsonl` (preferred) or `.agents/audit_log.json`.
 * Merges false-positive annotations if present.
 * @param {string} [rootDir]
 * @returns {AuditLogRecord[]}
 */
export function readAuditEntries(rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  /** @type {Map<string, AuditLogRecord>} */
  const byId = new Map();

  mergeLegacyJsonIntoMap(path.join(root, '.agents', 'audit_log.json'), byId);
  mergeJsonlIntoMap(path.join(root, '.agents', 'audit_log.jsonl'), byId);
  applyFalsePositives(path.join(root, '.agents', 'audit_false_positives.json'), byId);

  return Array.from(byId.values()).sort((a, b) => (a.epochMs || 0) - (b.epochMs || 0));
}

/**
 * Marks an audit event ID as a false positive with an explanatory note.
 * @param {string} eventId
 * @param {string} [note]
 * @param {{ rootDir?: string }} [options]
 * @returns {{ marked: boolean, eventId: string, note: string }}
 */
export function markFalsePositive(eventId, note = '', options = {}) {
  const root = path.resolve(options.rootDir || process.cwd());
  const fpPath = path.join(root, '.agents', 'audit_false_positives.json');
  fs.mkdirSync(path.dirname(fpPath), { recursive: true });
  /** @type {Record<string, FalsePositiveMeta>} */
  let map = {};
  if (fs.existsSync(fpPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(fpPath, 'utf-8'));
      if (parsed && typeof parsed === 'object') map = parsed;
    } catch { /* reset corrupted map */ }
  }
  const cleanNote = String(note || 'Marked as false positive').trim();
  map[String(eventId)] = { markedAt: new Date().toISOString(), note: cleanNote };
  fs.writeFileSync(fpPath, JSON.stringify(map, null, 2) + '\n', 'utf-8');
  return { marked: true, eventId: String(eventId), note: cleanNote };
}

/**
 * Appends an audit log entry to JSONL (atomic append), legacy JSON, and Markdown.
 * @param {AuditEntryInput} [entry]
 * @param {ThemeOptions & { legacyJson?: boolean }} [options]
 * @returns {AuditLogRecord}
 */
export function appendAuditLog(entry = {}, options = {}) {
  const rootDir = options.rootDir ? path.resolve(options.rootDir) : process.cwd();
  const theme = loadThemeConfig({ rootDir, theme: options.theme });
  const agentsDir = path.join(rootDir, '.agents');
  const logJsonl = path.join(agentsDir, 'audit_log.jsonl');
  const logJson = path.join(agentsDir, 'audit_log.json');
  const logMd = path.join(agentsDir, 'audit_log.md');

  if (!fs.existsSync(agentsDir)) {
    fs.mkdirSync(agentsDir, { recursive: true });
  }

  const now = new Date();
  const displayTime = formatAuditTimestamp(now, { rootDir, theme: options.theme });

  /** @type {AuditLogRecord} */
  const fullEntry = {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    epochMs: now.getTime(),
    timestamp: now.toISOString(),
    from: entry.from || theme.defaults.from,
    to: entry.to || theme.defaults.to,
    event: entry.event || 'governance_action',
    mission: entry.mission || 'General operational duty',
    healthStatus: entry.healthStatus || 'HEALTHY',
    securityStatus: entry.securityStatus || 'SECURE',
    details: entry.details || '',
    filesTouched: Array.isArray(entry.filesTouched) ? entry.filesTouched : []
  };

  if (entry.hookName) fullEntry.hookName = entry.hookName;
  if (entry.adapter) fullEntry.adapter = entry.adapter;
  if (entry.agentId !== undefined) fullEntry.agentId = entry.agentId;
  if (entry.sessionId !== undefined) fullEntry.sessionId = entry.sessionId;
  if (entry.toolName) fullEntry.toolName = entry.toolName;
  if (entry.ruleId !== undefined) fullEntry.ruleId = entry.ruleId;
  if (entry.decision) fullEntry.decision = entry.decision;
  if (typeof entry.durationMs === 'number') fullEntry.durationMs = Math.round(entry.durationMs * 100) / 100;
  if (entry.override !== undefined) fullEntry.override = entry.override;

  if (theme.mode !== 'standard') {
    fullEntry.missionClock = computeMissionDateCode(now);
  }

  if (entry.specMeta && typeof entry.specMeta === 'object') {
    fullEntry.specMeta = {
      specId: entry.specMeta.specId || null,
      gate: entry.specMeta.gate || null,
      verdict: entry.specMeta.verdict || null,
      reviewerModel: entry.specMeta.reviewerModel || null,
      crossModel: Boolean(entry.specMeta.crossModel)
    };
  }

  // O(1) atomic append to JSONL
  fs.appendFileSync(logJsonl, JSON.stringify(fullEntry) + '\n', 'utf-8');

  // Legacy JSON compatibility
  if (options.legacyJson !== false) {
    /** @type {AuditLogRecord[]} */
    let logs = [];
    if (fs.existsSync(logJson)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(logJson, 'utf-8'));
        if (Array.isArray(parsed)) logs = parsed;
      } catch {
        logs = [];
      }
    }
    logs.push(fullEntry);
    fs.writeFileSync(logJson, JSON.stringify(logs, null, 2), 'utf-8');
  }

  const mdHeader = !fs.existsSync(logMd)
    ? `# Agent Governance Audit Log\n\nImmutable ledger of guardrail checks, policy evaluations, and agent handoffs.\n\n---\n\n`
    : '';

  const specSummary = fullEntry.specMeta
    ? `\n- **Spec Review**: \`${fullEntry.specMeta.specId || 'spec'}\` | Gate: \`${fullEntry.specMeta.gate || '-'}\` | Verdict: \`${fullEntry.specMeta.verdict || '-'}\`${fullEntry.specMeta.reviewerModel ? ` | Reviewer: \`${fullEntry.specMeta.reviewerModel}\` (crossModel=${fullEntry.specMeta.crossModel})` : ''}`
    : '';
  const runtimeMeta = fullEntry.hookName
    ? `\n- **Runtime**: hook=\`${fullEntry.hookName}\`${fullEntry.adapter ? ` adapter=\`${fullEntry.adapter}\`` : ''}${fullEntry.ruleId ? ` rule=\`${fullEntry.ruleId}\`` : ''}${fullEntry.decision ? ` decision=\`${fullEntry.decision}\`` : ''}${typeof fullEntry.durationMs === 'number' ? ` (${fullEntry.durationMs}ms)` : ''}`
    : '';

  const mdEntry = `### ${displayTime} — \`${fullEntry.event}\`
- **From**: \`${fullEntry.from}\` -> **To**: \`${fullEntry.to}\`
- **Task**: ${fullEntry.mission}
- **Security**: \`${fullEntry.securityStatus}\` | **Policy Health**: \`${fullEntry.healthStatus}\`${runtimeMeta}${specSummary}
${fullEntry.filesTouched.length > 0 ? `- **Files Touched**: ${fullEntry.filesTouched.map(f => `\`${f}\``).join(', ')}` : ''}
${fullEntry.details ? `\n> ${fullEntry.details.replace(/\n/g, '\n> ')}\n` : ''}
---
`;

  fs.appendFileSync(logMd, mdHeader + mdEntry, 'utf-8');
  return fullEntry;
}

export const appendLogEntry = appendAuditLog;

async function runCli() {
  if (process.argv.includes('--test')) {
    console.log(`${getHookLabel('sim')} ${getHookLabel('audit')}: Running audit log writer self-test...`);
    const tmpDir = fs.mkdtempSync(path.join(process.cwd(), '.tmp-audit-'));
    let exitCode = 1;
    try {
      const entry = appendAuditLog({
        from: 'Lead Orchestrator',
        to: 'Security Guardrail',
        event: 'self_test',
        mission: 'Verify audit log JSONL, JSON, and Markdown ledger',
        healthStatus: 'HEALTHY (100%)',
        securityStatus: 'SECURE',
        hookName: 'audit-log-writer',
        adapter: 'generic',
        decision: 'allow',
        durationMs: 1.2,
        details: 'System bootstrapped with deterministic hooks.',
        filesTouched: ['.agents/hooks.json', '.agents/hooks/audit-log-writer.js']
      }, { rootDir: tmpDir });

      const jsonlOk = fs.existsSync(path.join(tmpDir, '.agents', 'audit_log.jsonl'));
      const jsonOk = fs.existsSync(path.join(tmpDir, '.agents', 'audit_log.json'));
      const mdOk = fs.existsSync(path.join(tmpDir, '.agents', 'audit_log.md'));
      const entries = readAuditEntries(tmpDir);
      if (jsonlOk && jsonOk && mdOk && entries.length === 1) {
        console.log(`Audit Log recorded entry: ${entry.id} (${entry.timestamp})`);
        console.log('[AUDIT LOG]: Self-test PASSED.');
        exitCode = 0;
      } else {
        console.error('Failed to write audit log files.');
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    process.exit(exitCode);
  }

  const raw = await readHookStdin(200);
  if (raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && ('tool_name' in parsed || 'tool' in parsed || 'hook_event_name' in parsed || 'hookEventName' in parsed)) {
        const event = parseProviderPayload(parsed, { eventType: 'postToolUse' });
        appendAuditLog({
          event: 'tool_invocation',
          mission: `Tool ${event.toolName || event.toolCategory}`,
          hookName: 'audit-log-writer',
          adapter: event.adapter,
          agentId: event.agentId,
          sessionId: event.sessionId,
          toolName: event.toolName,
          decision: 'allow',
          filesTouched: event.filePaths
        }, { rootDir: event.cwd });
        emitProviderResponse({ decision: 'allow', hookName: 'audit-log-writer' }, event);
      } else {
        appendAuditLog(parsed, { rootDir: parsed.rootDir || process.cwd() });
        console.log(JSON.stringify({ recorded: true }));
        process.exit(0);
      }
    } catch {
      process.exit(0);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  runCli();
}
