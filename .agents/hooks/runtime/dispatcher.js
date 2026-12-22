#!/usr/bin/env node
/**
 * ==============================================================================
 * STNG GOVERNANCE RUNTIME — UNIFIED HOOK DISPATCHER
 * ==============================================================================
 * Single deterministic entrypoint for all provider adapters (Claude Code,
 * Gemini CLI, Cursor, Antigravity, Generic). Chains applicable hooks, short-
 * circuits on block, tracks execution latency, and writes audit telemetry.
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readHookStdin, parseProviderPayload, emitProviderResponse } from './adapters.js';
import { loadPolicyConfig } from './policy-loader.js';
import { evaluateSecurity } from '../pre-tool-shell-guard.js';
import { evaluateCircuit } from '../edit-circuit-breaker.js';
import { evaluateCommitShellCommand } from '../git-commit-guard.js';
import { hasMobileAppSurface, evaluateAppStoreSubmitCommand } from '../app-store-compliance-guard.js';
import { hasUiSurface, checkStyleFile } from '../pre-commit-style-guard.js';
import { checkFilePolicyWithReport } from '../post-edit-policy-check.js';
import { checkFileLegalCompliance } from '../post-edit-legal-check.js';
import { verifySkillIntegrity } from '../skill-security-scanner.js';
import { checkAndAutoUpdate } from '../session-auto-update.js';
import { appendAuditLog } from '../audit-log-writer.js';

/**
 * @typedef {import('./event-schema.js').GovernanceEvent} GovernanceEvent
 * @typedef {import('./event-schema.js').GovernanceDecision} GovernanceDecision
 */

/** @param {string} rootDir @returns {string[]} */
function getStagedFiles(rootDir) {
  try {
    const out = execFileSync('git', ['-C', rootDir, 'diff', '--cached', '--name-only', '--diff-filter=ACMR'], { encoding: 'utf-8' });
    return out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => path.resolve(rootDir, l)).filter((p) => fs.existsSync(p));
  } catch {
    return [];
  }
}

/**
 * Records a governance decision to the audit ledger when telemetry policy applies.
 * @param {GovernanceEvent} event
 * @param {GovernanceDecision} decision
 * @param {ReturnType<typeof loadPolicyConfig>} policy
 */
function recordTelemetry(event, decision, policy) {
  const hasSuppressed = Array.isArray(decision.suppressed) && decision.suppressed.length > 0;
  const shouldLog =
    decision.decision === 'block' ||
    decision.decision === 'warn' ||
    Boolean(decision.override) ||
    hasSuppressed ||
    (event.eventType === 'sessionStart' && Boolean(decision.systemMessage)) ||
    policy.audit.logAllowed;

  if (!shouldLog) return;

  try {
    const eventName = decision.decision === 'block'
      ? 'security_blocked'
      : (decision.decision === 'warn' ? 'policy_warning' : (hasSuppressed || decision.override ? 'policy_override' : 'governance_action'));

    appendAuditLog({
      event: eventName,
      mission: `${event.eventType} (${event.toolName || event.toolCategory})`,
      healthStatus: decision.decision === 'block' ? 'BLOCKED' : (decision.decision === 'warn' ? 'WARNING' : 'HEALTHY'),
      securityStatus: decision.decision === 'block' ? 'BLOCKED' : 'SECURE',
      details: decision.reason || (decision.warnings || []).join(' | ') || decision.systemMessage || '',
      filesTouched: event.filePaths,
      hookName: decision.hookName,
      adapter: event.adapter,
      agentId: event.agentId,
      sessionId: event.sessionId,
      toolName: event.toolName,
      ruleId: decision.ruleId || null,
      decision: decision.decision,
      durationMs: decision.durationMs,
      override: decision.override || (hasSuppressed ? 'inline_suppression' : null)
    }, { rootDir: event.cwd, legacyJson: policy.audit.legacyJson });
  } catch { /* never break tool execution on audit write error */ }
}

/**
 * Evaluates staged UI/style files against Anti-AI-Slop rules during git commits.
 * @param {GovernanceEvent} event
 * @param {string} rootDir
 * @param {ReturnType<typeof loadPolicyConfig>} policy
 * @param {string[]} warnings
 * @returns {GovernanceDecision | null}
 */
function evaluatePreCommitUiStyle(event, rootDir, policy, warnings) {
  if (!policy.packs.includes('ui-style') || event.toolCategory !== 'shell') return null;
  if (!event.command || !/\bgit\s+commit\b/.test(event.command) || !hasUiSurface(rootDir)) return null;

  const staged = getStagedFiles(rootDir);
  /** @type {Array<Record<string, any>>} */
  const styleErrors = [];
  for (const sf of staged) {
    let content = '';
    try { content = fs.readFileSync(sf, 'utf-8'); } catch { continue; }
    const res = checkStyleFile(sf, content, { rootDir });
    for (const f of res.findings) {
      if (f.severity === 'WARNING') warnings.push(`[WARN:${f.ruleId}] ${f.message}`);
      else styleErrors.push({ ...f, file: sf });
    }
  }

  if (styleErrors.length === 0) return null;
  return {
    decision: 'block',
    hookName: 'pre-commit-style-guard',
    ruleId: styleErrors[0].ruleId,
    reason: `[STYLE GUARD]: Blocked commit due to ${styleErrors.length} style / Anti-AI-Slop violation(s): ${styleErrors[0].message}`,
    warnings,
    findings: styleErrors
  };
}

/**
 * Dispatches a canonical GovernanceEvent through the deterministic hook pipeline.
 * @param {GovernanceEvent} event
 * @param {{ skipAudit?: boolean }} [options]
 * @returns {GovernanceDecision}
 */
export function dispatchEvent(event, options = {}) {
  const start = performance.now();
  const rootDir = event.cwd || process.cwd();
  const policy = loadPolicyConfig(rootDir);
  /** @type {string[]} */
  const warnings = [];
  /** @type {Array<Record<string, any>>} */
  const findings = [];
  /** @type {Array<Record<string, any>>} */
  const suppressed = [];
  /** @type {string | null} */
  let override = null;

  /** @param {GovernanceDecision} res @returns {GovernanceDecision} */
  const finalize = (res) => {
    const completed = {
      ...res,
      durationMs: Math.round((performance.now() - start) * 100) / 100
    };
    if (!options.skipAudit) {
      recordTelemetry(event, completed, policy);
    }
    return completed;
  };

  if (event.eventType === 'sessionStart') {
    const res = checkAndAutoUpdate(rootDir, { quiet: true });
    const msg = res.status === 'updated'
      ? `[AUTO-UPDATE]: Updated ${res.framework} (${res.currentVersion} -> ${res.upstreamVersion}).`
      : res.status === 'update_available'
        ? `[AUTO-UPDATE]: Update pending (${res.currentVersion} -> ${res.upstreamVersion}).`
        : (res.status === 'blocked' || res.status === 'rollback')
          ? `[AUTO-UPDATE]: Update ${res.status} (${res.reason || res.error || 'security'}).`
          : undefined;
    return finalize({
      decision: 'allow',
      hookName: 'session-auto-update',
      systemMessage: msg
    });
  }

  if (event.eventType === 'preSkillInvocation') {
    const scanTarget = event.skillPath || event.filePaths[0];
    if (!scanTarget) {
      return finalize({ decision: 'allow', hookName: 'skill-security-scanner' });
    }
    const res = verifySkillIntegrity(scanTarget, { minScore: 85 });
    if (!res.passed || res.score < 85) {
      return finalize({
        decision: 'block',
        hookName: 'skill-security-scanner',
        ruleId: 'SKILL_SECURITY_VIOLATION',
        reason: `[SKILL SECURITY SCANNER]: Skill '${scanTarget}' failed integrity check (${res.score}/100).`,
        findings: res.findings
      });
    }
    return finalize({ decision: 'allow', hookName: 'skill-security-scanner' });
  }

  if (event.eventType === 'postToolUse') {
    for (const f of event.filePaths) {
      const abs = path.isAbsolute(f) ? f : path.resolve(rootDir, f);
      if (!fs.existsSync(abs)) continue;
      let content = '';
      try { content = fs.readFileSync(abs, 'utf-8'); } catch { continue; }

      const pol = checkFilePolicyWithReport(abs, content, { rootDir });
      for (const iss of pol.issues) {
        findings.push(iss);
        warnings.push(`[${iss.severity}] ${iss.ruleId}: ${iss.message}`);
      }
      for (const sup of pol.suppressed) {
        suppressed.push(sup);
      }

      if (!policy.packs.includes('legal-advisory')) continue;
      const leg = checkFileLegalCompliance(abs, content, /** @type {any} */ ({ rootDir }));
      for (const iss of leg) {
        findings.push(iss);
        warnings.push(`[${iss.severity}] ${iss.ruleId}: ${iss.message}`);
      }
    }

    const blocking = findings.filter((f) => f.severity === 'ERROR' || f.severity === 'CRITICAL');
    if (blocking.length > 0) {
      return finalize({
        decision: 'block',
        hookName: 'post-edit-governance',
        ruleId: blocking[0].ruleId,
        reason: blocking.map((b) => `${b.ruleId}: ${b.message}`).join(' | '),
        warnings,
        findings,
        suppressed
      });
    }
    return finalize({
      decision: warnings.length > 0 ? 'warn' : 'allow',
      hookName: 'post-edit-governance',
      ruleId: findings[0]?.ruleId,
      warnings,
      findings,
      suppressed
    });
  }

  // preToolUse pipeline
  const normalizedPayload = {
    ...event.rawPayload,
    tool: event.rawPayload.tool || event.toolName,
    args: event.rawPayload.args || {
      CommandLine: event.command || undefined,
      TargetFile: event.filePaths[0] || undefined
    }
  };

  const sec = evaluateSecurity(normalizedPayload, { rootDir, rigidity: policy.rigidity });
  if (!sec.allowed) {
    return finalize({
      decision: 'block',
      hookName: 'pre-tool-shell-guard',
      ruleId: sec.ruleId || 'SECURITY_GUARD_BLOCK',
      reason: sec.reason
    });
  }
  if (sec.warning) {
    warnings.push(sec.warning);
    if (policy.rigidity === 'fast-track') override = 'fast-track';
  }

  const circuit = evaluateCircuit(normalizedPayload, { rootDir });
  if (!circuit.allowed) {
    return finalize({
      decision: 'block',
      hookName: 'edit-circuit-breaker',
      ruleId: circuit.ruleId || 'CIRCUIT_BREAKER_TRIPPED',
      reason: circuit.reason
    });
  }

  const commit = evaluateCommitShellCommand(normalizedPayload, { rigidity: policy.rigidity });
  if (!commit.allowed) {
    return finalize({
      decision: 'block',
      hookName: 'git-commit-guard',
      ruleId: 'CONVENTIONAL_COMMIT_INVALID',
      reason: commit.reason
    });
  }
  if (commit.warning) warnings.push(commit.warning);

  if (policy.packs.includes('mobile-store') || hasMobileAppSurface(rootDir)) {
    const store = evaluateAppStoreSubmitCommand(normalizedPayload, { rootDir });
    if (!store.allowed) {
      return finalize({
        decision: 'block',
        hookName: 'app-store-compliance-guard',
        ruleId: 'APPSTORE_SUBMIT_BLOCKED',
        reason: store.reason,
        findings: store.findings
      });
    }
    if (store.warning) {
      warnings.push(store.warning);
      override = 'APP_STORE_GUARD_OK';
    }
  }

  const styleBlock = evaluatePreCommitUiStyle(event, rootDir, policy, warnings);
  if (styleBlock) return finalize(styleBlock);

  return finalize({
    decision: warnings.length > 0 ? 'warn' : 'allow',
    hookName: 'stng-dispatcher',
    warnings,
    override
  });
}

async function runCli() {
  const args = process.argv.slice(2);
  const eventArg = args.find((a) => a.startsWith('--event='));
  const adapterArg = args.find((a) => a.startsWith('--adapter='));
  const eventHint = eventArg ? eventArg.slice('--event='.length) : undefined;
  const adapterHint = adapterArg ? adapterArg.slice('--adapter='.length) : 'auto';

  const raw = (await readHookStdin(250)).trim();
  let parsed = {};
  if (raw) {
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const isBlockingEvent = !eventHint || eventHint === 'preToolUse' || eventHint === 'preSkillInvocation';
      if (isBlockingEvent) {
        console.error(`[STNG DISPATCHER]: Invalid hook payload JSON (fail-closed): ${message}`);
        console.log(JSON.stringify({ continue: false, reason: `Invalid hook payload JSON: ${message}` }));
        process.exit(1);
      }
      process.exit(0);
    }
  }

  const event = parseProviderPayload(parsed, { adapter: adapterHint, eventType: eventHint });
  const decision = dispatchEvent(event);
  emitProviderResponse(decision, event);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  runCli();
}
