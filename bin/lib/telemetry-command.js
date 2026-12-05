/**
 * ==============================================================================
 * STNG-CLI: AUDIT TELEMETRY (`stng audit-stats`)
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { readAuditEntries } from '../../.agents/hooks/audit-log-writer.js';

const CYAN = '\x1b[36m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const RED = '\x1b[31m';
const BOLD = '\x1b[1m';
const NC = '\x1b[0m';

/** @param {string} [since] @returns {number | null} */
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

/** @param {any[]} entries */
function aggregateStats(entries) {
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
  const latencyMs = { p50: pct(0.5), p95: pct(0.95), max: latencies.length > 0 ? latencies[latencies.length - 1] : 0 };
  const falsePositiveRate = entries.length > 0 ? Math.round((falsePositives / entries.length) * 10000) / 10000 : 0;

  return {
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
}

/**
 * Displays aggregated audit log telemetry.
 * @param {string} [targetDir]
 * @param {{ since?: string, json?: boolean, byRule?: boolean, byAdapter?: boolean, exportFormat?: string }} [options]
 * @returns {import('../../types/index.d.ts').AuditLogStats | null}
 */
export function executeAuditStats(targetDir = process.cwd(), options = {}) {
  const logJsonPath = path.join(targetDir, '.agents/audit_log.json');
  const logJsonlPath = path.join(targetDir, '.agents/audit_log.jsonl');
  const emptyStats = { total: 0, roleCounts: {}, ruleCounts: {}, adapterCounts: {}, securityBlocks: 0, policyWarnings: 0, overrides: 0, falsePositives: 0, falsePositiveRate: 0, coldReviewPasses: 0, coldReviewAborts: 0, churnHotspots: {}, latencyMs: { p50: 0, p95: 0, max: 0 } };

  if (!fs.existsSync(logJsonPath) && !fs.existsSync(logJsonlPath)) {
    if (options.json) console.log(JSON.stringify(emptyStats, null, 2));
    else console.log(`\n${YELLOW}No audit log ledger found at .agents/audit_log.json${NC}\n`);
    return emptyStats;
  }

  let entries = readAuditEntries(targetDir);
  const sinceMs = parseSinceMs(options.since);
  if (sinceMs !== null) {
    const cutoff = Date.now() - sinceMs;
    entries = entries.filter((e) => (e.epochMs || 0) >= cutoff);
  }

  const stats = aggregateStats(entries);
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
    console.log(`# STNG Governance Telemetry\n- Total: ${stats.total}\n- Blocks: ${stats.securityBlocks}\n- Warnings: ${stats.policyWarnings}\n- Overrides: ${stats.overrides}\n- False Positives: ${stats.falsePositives}\n- Latency (ms): p50=${stats.latencyMs.p50}, p95=${stats.latencyMs.p95}, max=${stats.latencyMs.max}`);
    return stats;
  }

  console.log(`\n${CYAN}${BOLD}GOVERNANCE AUDIT LOG TELEMETRY${NC}`);
  console.log(`${BOLD}------------------------------------------------------------${NC}`);
  console.log(`Total Audit Entries Recorded:   ${BOLD}${stats.total}${NC}`);
  console.log(`Security Guardrail Blocks:      ${stats.securityBlocks > 0 ? RED : GREEN}${stats.securityBlocks}${NC}`);
  console.log(`Policy Health Warnings:         ${stats.policyWarnings > 0 ? YELLOW : GREEN}${stats.policyWarnings}${NC}`);
  console.log(`Overrides / Suppressions:       ${stats.overrides > 0 ? YELLOW : GREEN}${stats.overrides}${NC}`);
  console.log(`False Positives Marked:         ${stats.falsePositives} (${(stats.falsePositiveRate * 100).toFixed(1)}%)`);
  if (stats.coldReviewPasses + stats.coldReviewAborts > 0) {
    console.log(`Zero-Context Cold Reviews:      ${GREEN}${stats.coldReviewPasses} pass${NC} / ${stats.coldReviewAborts > 0 ? YELLOW : GREEN}${stats.coldReviewAborts} abort${NC}`);
  }
  console.log(`\n${BOLD}Role Activity Breakdown:${NC}`);
  for (const [role, count] of Object.entries(stats.roleCounts)) {
    console.log(`  ${role.padEnd(28)} ${CYAN}${'█'.repeat(Math.min(count * 2, 28))}${NC} (${count})`);
  }
  console.log(`${BOLD}------------------------------------------------------------${NC}\n`);
  return stats;
}
