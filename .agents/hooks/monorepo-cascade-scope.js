#!/usr/bin/env node
/**
 * ==============================================================================
 * MONOREPO CASCADE IMPACT SCOPER v2 (Workspace Dependency DAG)
 * ==============================================================================
 */

import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getHookLabel } from './theme-loader.js';
import { loadPolicyConfig, matchGlob } from './runtime/policy-loader.js';
import { discoverWorkspaceTopology } from './runtime/workspace-discovery.js';

export { discoverWorkspaceTopology };

const scopeLabel = () => getHookLabel('cascade');
const simLabel = () => getHookLabel('sim');

export const TOPOLOGY_RULES = [
  { sourceMatch: /^packages\/shared-types\//, affects: ['apps/web', 'apps/mobile', 'apps/api', 'apps/landing', 'apps/extension'] },
  { sourceMatch: /^packages\/shared-utils\//, affects: ['apps/web', 'apps/mobile', 'apps/api'] },
  { sourceMatch: /^packages\/ui-tokens\//, affects: ['apps/web', 'apps/mobile', 'apps/landing'] },
  { sourceMatch: /^apps\/api\//, affects: ['apps/api'] },
  { sourceMatch: /^apps\/mobile\//, affects: ['apps/mobile'] },
  { sourceMatch: /^apps\/web\//, affects: ['apps/web'] }
];

const DEFAULT_GLOBAL_ROOT_FILES = new Set([
  'package.json', 'pnpm-lock.yaml', 'package-lock.json', 'yarn.lock',
  'pnpm-workspace.yaml', 'turbo.json', 'tsconfig.json', 'tsconfig.base.json', 'biome.json'
]);
const DEFAULT_GLOBAL_ROOT_REGEX = /^(?:eslint\.config\.[cm]?[jt]s|\.eslintrc(?:\.[a-z]+)?|vite\.config\.[cm]?[jt]s|vitest\.config\.[cm]?[jt]s)$/;

/**
 * @typedef {{
 *   affected: string[],
 *   direct: string[],
 *   transitive: string[],
 *   globalTriggerFiles: string[],
 *   graph: Record<string, string[]>
 * }} CascadeReport
 */

/** @param {string} normalizedFile @param {string[]} customPatterns @returns {boolean} */
function isGlobalTriggerFile(normalizedFile, customPatterns) {
  if (normalizedFile.includes('/')) return matchGlob(normalizedFile, customPatterns);
  return DEFAULT_GLOBAL_ROOT_FILES.has(normalizedFile) || DEFAULT_GLOBAL_ROOT_REGEX.test(normalizedFile) || matchGlob(normalizedFile, customPatterns);
}

/** @param {string} startPkg @param {import('./runtime/workspace-discovery.js').WorkspaceTopology} topology @param {Set<string>} direct @param {Set<string>} transitive */
function expandTransitiveDependents(startPkg, topology, direct, transitive) {
  const queue = [startPkg];
  const visited = new Set([startPkg]);
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) continue;
    for (const depName of topology.dependentsOf.get(current) || []) {
      if (visited.has(depName)) continue;
      visited.add(depName);
      const depDir = topology.nameToDir.get(depName);
      if (depDir && !direct.has(depDir)) transitive.add(depDir);
      queue.push(depName);
    }
  }
}

/**
 * Computes a detailed cascade impact report (direct, transitive, global triggers, DAG).
 * @param {string[]} [changedFiles]
 * @param {string} [rootDir]
 * @returns {CascadeReport}
 */
export function calculateCascadeReport(changedFiles = [], rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  const policy = loadPolicyConfig(root);
  const topology = discoverWorkspaceTopology(root);
  /** @type {Set<string>} */
  const direct = new Set();
  /** @type {Set<string>} */
  const transitive = new Set();
  /** @type {Set<string>} */
  const globalTriggerFiles = new Set();

  if (topology && topology.dirToName.size > 0) {
    const sortedDirs = Array.from(topology.dirToName.entries()).sort((a, b) => b[0].length - a[0].length);
    for (const file of changedFiles) {
      const normalized = String(file || '').replace(/^\.\//, '').replace(/\\/g, '/');
      if (!normalized) continue;
      if (isGlobalTriggerFile(normalized, policy.cascade.globalConfigPatterns)) {
        globalTriggerFiles.add(normalized);
        for (const relDir of topology.dirToName.keys()) direct.add(relDir);
        continue;
      }
      const match = sortedDirs.find(([relDir]) => normalized === relDir || normalized.startsWith(relDir + '/'));
      if (match) {
        direct.add(match[0]);
        expandTransitiveDependents(match[1], topology, direct, transitive);
      }
    }
  }

  const affectedSet = new Set([...direct, ...transitive]);
  if (affectedSet.size === 0) {
    for (const file of changedFiles) {
      const normalized = String(file || '').replace(/^\.\//, '').replace(/\\/g, '/');
      for (const rule of TOPOLOGY_RULES) {
        if (!rule.sourceMatch.test(normalized)) continue;
        for (const target of rule.affects) { affectedSet.add(target); direct.add(target); }
      }
    }
  }

  /** @type {Record<string, string[]>} */
  const graph = {};
  if (topology) {
    for (const [pkg, deps] of topology.dependentsOf.entries()) {
      graph[topology.nameToDir.get(pkg) || pkg] = Array.from(deps).map((d) => topology.nameToDir.get(d) || d);
    }
  }

  return {
    affected: Array.from(affectedSet),
    direct: Array.from(direct),
    transitive: Array.from(transitive),
    globalTriggerFiles: Array.from(globalTriggerFiles),
    graph
  };
}

/**
 * Calculates downstream affected projects based on changed file paths.
 * @param {string[]} [changedFiles]
 * @param {string} [rootDir]
 * @returns {string[]} List of affected packages/apps
 */
export function calculateAffectedNodes(changedFiles = [], rootDir = process.cwd()) {
  return calculateCascadeReport(changedFiles, rootDir).affected;
}

/** @param {string} rootDir @param {string[]} args @returns {string[]} */
function collectGitChangedFiles(rootDir, args) {
  try {
    const baseArg = args.find((a) => a.startsWith('--base='));
    if (baseArg) {
      const out = execFileSync('git', ['-C', rootDir, 'diff', '--name-only', `${baseArg.slice('--base='.length)}...HEAD`], { encoding: 'utf-8' });
      return out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    }
    if (args.includes('--staged')) {
      const out = execFileSync('git', ['-C', rootDir, 'diff', '--cached', '--name-only'], { encoding: 'utf-8' });
      return out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    }
    const out = execFileSync('git', ['-C', rootDir, 'status', '--porcelain'], { encoding: 'utf-8' });
    return out.split(/\r?\n/).map((l) => l.slice(3).trim()).filter(Boolean);
  } catch {
    return [];
  }
}

function runCli() {
  const args = process.argv.slice(2);
  if (args.includes('--test')) {
    console.log(`${simLabel()} ${scopeLabel()}: Running monorepo cascade scope self-test...`);
    const sampleChanges = ['packages/shared-types/src/workday.ts', 'apps/mobile/src/screens/PunchScreen.tsx'];
    const affected = calculateAffectedNodes(sampleChanges);
    if (affected.includes('apps/web') && affected.includes('apps/api') && affected.includes('apps/mobile')) {
      console.log(`${scopeLabel()}: Self-test PASSED.`);
      process.exit(0);
    }
    console.error('FAILED to map cascade impact.');
    process.exit(1);
  }

  const rootDir = process.cwd();
  const positionalFiles = args.filter((a) => !a.startsWith('-'));
  const changedFiles = positionalFiles.length > 0 ? positionalFiles : collectGitChangedFiles(rootDir, args);
  const report = calculateCascadeReport(changedFiles, rootDir);

  if (args.includes('--json')) { console.log(JSON.stringify({ changedFiles, ...report }, null, 2)); process.exit(0); }
  if (args.includes('--turbo-filters')) {
    const topology = discoverWorkspaceTopology(rootDir);
    console.log(report.affected.map((dir) => `--filter=${topology?.dirToName.get(dir) || dir}`).join(' '));
    process.exit(0);
  }
  if (report.affected.length === 0) console.log(`${scopeLabel()}: No affected workspace packages detected.`);
  else console.log(`${scopeLabel()}: Affected packages (${report.affected.length}): ${report.affected.join(', ')}`);
  process.exit(0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  runCli();
}
