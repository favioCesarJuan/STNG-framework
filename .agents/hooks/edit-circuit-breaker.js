#!/usr/bin/env node
/**
 * ==============================================================================
 * EDIT CIRCUIT BREAKER GUARDRAIL (preToolUse Hook)
 * ==============================================================================
 * Prevents runaway token consumption and infinite edit loops by monitoring
 * rapid, repetitive edit attempts on the same file within a sliding window.
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { getHookLabel } from './theme-loader.js';
import { classifyTool, extractFilePaths } from './runtime/event-schema.js';
import { readHookStdin, parseProviderPayload, emitProviderResponse } from './runtime/adapters.js';
import { loadPolicyConfig } from './runtime/policy-loader.js';

const WINDOW_MS = 10 * 60 * 1000;
const MAX_CHURN_THRESHOLD = 5;

const guardLabel = () => getHookLabel('circuit');
const simLabel = () => getHookLabel('sim');

export function getStateFilePath(rootDir = process.cwd()) {
  return path.join(path.resolve(rootDir), '.agents', '.circuit_state.json');
}

/**
 * @typedef {{ targets: Record<string, number[]> }} CircuitState
 * @typedef {{
 *   tool?: string,
 *   tool_name?: string,
 *   tool_input?: Record<string, any>,
 *   cwd?: string,
 *   args?: { TargetFile?: string, target_file?: string, file?: string, path?: string, file_path?: string }
 * }} CircuitPayload
 * @typedef {{ rootDir?: string, maxThreshold?: number, windowMs?: number }} CircuitOptions
 */

/** @param {string} [rootDir] @returns {CircuitState} */
export function loadState(rootDir = process.cwd()) {
  const filePath = getStateFilePath(rootDir);
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    }
  } catch { /* fallback: unreadable or corrupted circuit state resets cleanly */ }
  return { targets: {} };
}

/** @param {CircuitState} state @param {string} [rootDir] */
export function saveState(state, rootDir = process.cwd()) {
  const filePath = getStateFilePath(rootDir);
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(filePath, JSON.stringify(state, null, 2), 'utf-8');
}

export function resetCircuit(rootDir = process.cwd()) {
  const filePath = getStateFilePath(rootDir);
  if (fs.existsSync(filePath)) {
    try {
      fs.unlinkSync(filePath);
    } catch { /* ignore missing or locked state file */ }
  }
}

/**
 * Evaluates whether an edit operation trips the circuit breaker.
 * @param {CircuitPayload} [payload]
 * @param {CircuitOptions} [options]
 * @returns {{ allowed: boolean, reason?: string, count: number, ruleId?: string }}
 */
export function evaluateCircuit(payload = {}, options = {}) {
  const tool = payload.tool || payload.tool_name || '';
  const category = classifyTool(tool);
  const rootDir = options.rootDir || payload.cwd || process.cwd();
  const policy = loadPolicyConfig(rootDir);
  const maxThreshold = options.maxThreshold || policy.thresholds.circuitMaxEdits || MAX_CHURN_THRESHOLD;
  const windowMs = options.windowMs || policy.thresholds.circuitWindowMs || WINDOW_MS;

  if (category !== 'file_write' && category !== 'file_edit') {
    return { allowed: true, count: 0 };
  }

  const rawArgs = payload.args || payload.tool_input || {};
  const targetFiles = extractFilePaths(rawArgs);
  if (targetFiles.length === 0) {
    return { allowed: true, count: 0 };
  }

  const now = Date.now();
  const state = loadState(rootDir);
  if (!state.targets) state.targets = {};

  let maxCount = 0;
  for (const targetFile of targetFiles) {
    const normalized = path.resolve(rootDir, targetFile);
    if (!Array.isArray(state.targets[normalized])) {
      state.targets[normalized] = [];
    }

    const activeTimestamps = state.targets[normalized].filter(t => (now - t) < windowMs);
    activeTimestamps.push(now);
    state.targets[normalized] = activeTimestamps;
    if (activeTimestamps.length > maxCount) maxCount = activeTimestamps.length;

    if (activeTimestamps.length > maxThreshold) {
      saveState(state, rootDir);
      const relTarget = path.relative(rootDir, normalized);
      return {
        allowed: false,
        count: activeTimestamps.length,
        ruleId: 'CIRCUIT_BREAKER_TRIPPED',
        reason: `${guardLabel()}: Excessive modification churn detected for '${relTarget}' (${activeTimestamps.length} edits in under ${Math.round(windowMs / 60000)}m). Execution halted to prevent token runaway.`
      };
    }
  }

  saveState(state, rootDir);
  return { allowed: true, count: maxCount };
}

async function runCli() {
  if (process.argv.includes('--reset')) {
    resetCircuit();
    console.log(`${guardLabel()}: State reset successfully. Counters cleared.`);
    process.exit(0);
  }

  if (process.argv.includes('--test')) {
    console.log(`${simLabel()} ${guardLabel()}: Running Circuit Breaker self-test...`);
    const testDir = fs.mkdtempSync(path.join(process.cwd(), '.circuit-test-'));

    try {
      const payload = {
        tool: 'replace_file_content',
        args: { TargetFile: 'src/core/AuthService.ts' }
      };

      for (let i = 1; i <= 5; i++) {
        const res = evaluateCircuit(payload, { rootDir: testDir, maxThreshold: 5 });
        if (!res.allowed) throw new Error(`Should allow edit #${i}`);
      }

      const tripRes = evaluateCircuit(payload, { rootDir: testDir, maxThreshold: 5 });
      if (tripRes.allowed) throw new Error('6th edit must trip the circuit breaker');
      console.log('Tripped as expected:', tripRes.reason);

      resetCircuit(testDir);
      const postResetRes = evaluateCircuit(payload, { rootDir: testDir, maxThreshold: 5 });
      if (!postResetRes.allowed) throw new Error('Post-reset edit must be allowed');

      console.log(`${guardLabel()}: Circuit Breaker self-test PASSED.`);
    } finally {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
    return;
  }

  const inputData = await readHookStdin(250);
  if (!inputData.trim()) process.exit(0);

  let rawObj = {};
  try {
    rawObj = JSON.parse(inputData);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const reason = `${guardLabel()}: Invalid hook payload JSON (fail-closed): ${message}`;
    console.error(reason);
    console.log(JSON.stringify({ continue: false, reason }));
    process.exit(1);
  }

  const event = parseProviderPayload(rawObj, { eventType: 'preToolUse' });
  const verdict = evaluateCircuit(rawObj, { rootDir: event.cwd });
  emitProviderResponse({
    decision: verdict.allowed ? 'allow' : 'block',
    hookName: 'edit-circuit-breaker',
    ruleId: verdict.ruleId,
    reason: verdict.reason
  }, event);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  runCli();
}
