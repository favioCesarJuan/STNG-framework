#!/usr/bin/env node
/**
 * ==============================================================================
 * MONOREPO CASCADE IMPACT SCOPER v2 (Workspace Dependency DAG)
 * ==============================================================================
 * Maps modified files to direct and transitive downstream packages using:
 *   1. pnpm-workspace.yaml & package.json#workspaces discovery
 *   2. package.json dependencies (deps, devDeps, peerDeps, optionalDeps)
 *   3. tsconfig.json project references
 *   4. .agents/policy.json#cascade.customEdges (for polyglot services)
 *   5. Root global config blast-radius detection
 *   6. Static heuristic fallback when no workspace manifest is present
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getHookLabel } from './theme-loader.js';
import { loadPolicyConfig, matchGlob } from './runtime/policy-loader.js';

const scopeLabel = () => getHookLabel('cascade');
const simLabel = () => getHookLabel('sim');

export const TOPOLOGY_RULES = [
  {
    sourceMatch: /^packages\/shared-types\//,
    affects: ['apps/web', 'apps/mobile', 'apps/api', 'apps/landing', 'apps/extension']
  },
  {
    sourceMatch: /^packages\/shared-utils\//,
    affects: ['apps/web', 'apps/mobile', 'apps/api']
  },
  {
    sourceMatch: /^packages\/ui-tokens\//,
    affects: ['apps/web', 'apps/mobile', 'apps/landing']
  },
  {
    sourceMatch: /^apps\/api\//,
    affects: ['apps/api']
  },
  {
    sourceMatch: /^apps\/mobile\//,
    affects: ['apps/mobile']
  },
  {
    sourceMatch: /^apps\/web\//,
    affects: ['apps/web']
  }
];

const DEFAULT_GLOBAL_ROOT_FILES = new Set([
  'package.json',
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'pnpm-workspace.yaml',
  'turbo.json',
  'tsconfig.json',
  'tsconfig.base.json',
  'biome.json'
]);

const DEFAULT_GLOBAL_ROOT_REGEX = /^(?:eslint\.config\.[cm]?[jt]s|\.eslintrc(?:\.[a-z]+)?|vite\.config\.[cm]?[jt]s|vitest\.config\.[cm]?[jt]s)$/;
const SKIP_SCAN_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.turbo', '.agents', 'coverage']);

/**
 * @typedef {{
 *   dirToName: Map<string, string>,
 *   nameToDir: Map<string, string>,
 *   dependentsOf: Map<string, Set<string>>
 * }} WorkspaceTopology
 *
 * @typedef {{
 *   affected: string[],
 *   direct: string[],
 *   transitive: string[],
 *   globalTriggerFiles: string[],
 *   graph: Record<string, string[]>
 * }} CascadeReport
 */

/** @param {string} raw @returns {any | null} */
function parseJsoncSafe(raw) {
  try {
    const cleaned = raw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

/**
 * Minimal zero-dep parser for `packages:` entries in `pnpm-workspace.yaml`.
 * @param {string} root
 * @returns {string[]}
 */
function readPnpmWorkspaceGlobs(root) {
  const wsYaml = path.join(root, 'pnpm-workspace.yaml');
  if (!fs.existsSync(wsYaml)) return [];
  try {
    const lines = fs.readFileSync(wsYaml, 'utf-8').split(/\r?\n/);
    const globs = [];
    let inPackages = false;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      if (/^packages\s*:/.test(trimmed)) {
        inPackages = true;
        continue;
      }
      if (inPackages) {
        if (/^[A-Za-z0-9_-]+\s*:/.test(trimmed) && !trimmed.startsWith('-')) break;
        const m = trimmed.match(/^-\s*['"]?([^'"]+)['"]?$/);
        if (m && m[1]) globs.push(m[1].trim());
      }
    }
    return globs;
  } catch {
    return [];
  }
}

/** @param {string} root @returns {string[]} */
function readWorkspaceGlobs(root) {
  const fromYaml = readPnpmWorkspaceGlobs(root);
  if (fromYaml.length > 0) return fromYaml;

  const pkgPath = path.join(root, 'package.json');
  if (!fs.existsSync(pkgPath)) return [];
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    if (Array.isArray(pkg.workspaces)) return pkg.workspaces.map(String);
    if (pkg.workspaces && Array.isArray(pkg.workspaces.packages)) return pkg.workspaces.packages.map(String);
  } catch { /* ignore invalid root package.json */ }
  return [];
}

/**
 * Expands workspace globs (supporting `*`, `**`, and `!` exclusions) into package dirs.
 * @param {string} root
 * @param {string[]} globs
 * @returns {Array<{ relPath: string, fullPath: string, pkgJsonPath: string }>}
 */
function expandWorkspacePackageDirs(root, globs) {
  const includes = globs.filter((g) => !g.startsWith('!'));
  const excludes = globs.filter((g) => g.startsWith('!')).map((g) => g.slice(1));
  /** @type {Map<string, { relPath: string, fullPath: string, pkgJsonPath: string }>} */
  const found = new Map();

  /** @param {string} dir @param {number} depth */
  const walk = (dir, depth) => {
    if (depth > 5) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const rel = path.relative(root, dir).replace(/\\/g, '/');
    if (rel) {
      const pkgJson = path.join(dir, 'package.json');
      if (fs.existsSync(pkgJson) && matchGlob(rel, includes) && !matchGlob(rel, excludes)) {
        found.set(rel, { relPath: rel, fullPath: dir, pkgJsonPath: pkgJson });
      }
    }
    for (const ent of entries) {
      if (!ent.isDirectory() || SKIP_SCAN_DIRS.has(ent.name)) continue;
      walk(path.join(dir, ent.name), depth + 1);
    }
  };

  walk(root, 0);
  return Array.from(found.values());
}

/**
 * Discovers monorepo package directories and builds a dependency DAG.
 * @param {string} [rootDir]
 * @returns {WorkspaceTopology|null}
 */
export function discoverWorkspaceTopology(rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  const globs = readWorkspaceGlobs(root);
  /** @type {Array<{ relPath: string, fullPath: string, pkgJsonPath: string }>} */
  let pkgDirs = [];

  if (globs.length > 0) {
    pkgDirs = expandWorkspacePackageDirs(root, globs);
  }

  if (pkgDirs.length === 0) {
    const candidateRoots = ['apps', 'packages', 'libs', 'services', 'modules'];
    for (const cand of candidateRoots) {
      const parent = path.join(root, cand);
      if (fs.existsSync(parent) && fs.statSync(parent).isDirectory()) {
        for (const child of fs.readdirSync(parent)) {
          const fullChild = path.join(parent, child);
          const pkgJson = path.join(fullChild, 'package.json');
          if (fs.existsSync(pkgJson)) {
            pkgDirs.push({
              relPath: path.posix.join(cand, child),
              fullPath: fullChild,
              pkgJsonPath: pkgJson
            });
          }
        }
      }
    }
  }

  if (pkgDirs.length === 0) {
    return null;
  }

  /** @type {Map<string, string>} */
  const dirToName = new Map();
  /** @type {Map<string, string>} */
  const nameToDir = new Map();
  /** @type {Map<string, string[]>} */
  const pkgDeps = new Map();

  for (const item of pkgDirs) {
    try {
      const data = JSON.parse(fs.readFileSync(item.pkgJsonPath, 'utf-8'));
      const pkgName = data.name || item.relPath;
      dirToName.set(item.relPath, pkgName);
      nameToDir.set(pkgName, item.relPath);

      const allDeps = {
        ...(data.dependencies || {}),
        ...(data.devDependencies || {}),
        ...(data.peerDependencies || {}),
        ...(data.optionalDependencies || {})
      };
      pkgDeps.set(pkgName, Object.keys(allDeps));
    } catch { /* fallback: skip malformed package.json in workspace scan */ }
  }

  // Merge TypeScript project references (`tsconfig.json#references`)
  for (const item of pkgDirs) {
    const pkgName = dirToName.get(item.relPath);
    if (!pkgName) continue;
    const tscPath = path.join(item.fullPath, 'tsconfig.json');
    if (!fs.existsSync(tscPath)) continue;
    try {
      const tsc = parseJsoncSafe(fs.readFileSync(tscPath, 'utf-8'));
      if (tsc && Array.isArray(tsc.references)) {
        const currentDeps = pkgDeps.get(pkgName) || [];
        for (const ref of tsc.references) {
          if (!ref || typeof ref.path !== 'string') continue;
          const refAbs = path.resolve(item.fullPath, ref.path);
          const refRel = path.relative(root, refAbs).replace(/\\/g, '/').replace(/\/tsconfig\.json$/, '');
          const targetPkg = dirToName.get(refRel);
          if (targetPkg && !currentDeps.includes(targetPkg)) {
            currentDeps.push(targetPkg);
          }
        }
        pkgDeps.set(pkgName, currentDeps);
      }
    } catch { /* ignore unreadable tsconfig.json */ }
  }

  /** @type {Map<string, Set<string>>} */
  const dependentsOf = new Map();
  for (const [pkgName, deps] of pkgDeps.entries()) {
    for (const dep of deps) {
      if (nameToDir.has(dep)) {
        let set = dependentsOf.get(dep);
        if (!set) {
          set = new Set();
          dependentsOf.set(dep, set);
        }
        set.add(pkgName);
      }
    }
  }

  // Merge custom polyglot edges from `.agents/policy.json`
  const policy = loadPolicyConfig(root);
  for (const edge of policy.cascade.customEdges) {
    if (!edge || typeof edge.from !== 'string' || !Array.isArray(edge.affects)) continue;
    const fromDir = edge.from.replace(/^\.\//, '').replace(/\\/g, '/');
    const fromName = dirToName.get(fromDir) || fromDir;
    if (!dirToName.has(fromDir)) {
      dirToName.set(fromDir, fromName);
      nameToDir.set(fromName, fromDir);
    }
    let set = dependentsOf.get(fromName);
    if (!set) {
      set = new Set();
      dependentsOf.set(fromName, set);
    }
    for (const target of edge.affects) {
      const targetDir = String(target).replace(/^\.\//, '').replace(/\\/g, '/');
      const targetName = dirToName.get(targetDir) || targetDir;
      if (!dirToName.has(targetDir)) {
        dirToName.set(targetDir, targetName);
        nameToDir.set(targetName, targetDir);
      }
      set.add(targetName);
    }
  }

  return { dirToName, nameToDir, dependentsOf };
}

/**
 * Checks whether a root-level file triggers global blast radius across all packages.
 * @param {string} normalizedFile
 * @param {string[]} customPatterns
 * @returns {boolean}
 */
function isGlobalTriggerFile(normalizedFile, customPatterns) {
  if (normalizedFile.includes('/')) {
    return matchGlob(normalizedFile, customPatterns);
  }
  return (
    DEFAULT_GLOBAL_ROOT_FILES.has(normalizedFile) ||
    DEFAULT_GLOBAL_ROOT_REGEX.test(normalizedFile) ||
    matchGlob(normalizedFile, customPatterns)
  );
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
    // Longest-prefix sort ensures nested workspaces match before parent dirs
    const sortedDirs = Array.from(topology.dirToName.entries())
      .sort((a, b) => b[0].length - a[0].length);

    for (const file of changedFiles) {
      const normalized = String(file || '').replace(/^\.\//, '').replace(/\\/g, '/');
      if (!normalized) continue;

      if (isGlobalTriggerFile(normalized, policy.cascade.globalConfigPatterns)) {
        globalTriggerFiles.add(normalized);
        for (const relDir of topology.dirToName.keys()) {
          direct.add(relDir);
        }
        continue;
      }

      let matchedRelDir = null;
      let matchedPkgName = null;
      for (const [relDir, pkgName] of sortedDirs) {
        if (normalized === relDir || normalized.startsWith(relDir + '/')) {
          matchedRelDir = relDir;
          matchedPkgName = pkgName;
          break;
        }
      }

      if (matchedRelDir && matchedPkgName) {
        direct.add(matchedRelDir);
        const queue = [matchedPkgName];
        const visited = new Set([matchedPkgName]);

        while (queue.length > 0) {
          const current = queue.shift();
          if (!current) continue;
          const dependents = topology.dependentsOf.get(current) || [];
          for (const depName of dependents) {
            if (!visited.has(depName)) {
              visited.add(depName);
              const depDir = topology.nameToDir.get(depName);
              if (depDir && !direct.has(depDir)) transitive.add(depDir);
              queue.push(depName);
            }
          }
        }
      }
    }
  }

  const affectedSet = new Set([...direct, ...transitive]);
  if (affectedSet.size === 0) {
    for (const file of changedFiles) {
      const normalized = String(file || '').replace(/^\.\//, '').replace(/\\/g, '/');
      for (const rule of TOPOLOGY_RULES) {
        if (rule.sourceMatch.test(normalized)) {
          for (const target of rule.affects) {
            affectedSet.add(target);
            direct.add(target);
          }
        }
      }
    }
  }

  /** @type {Record<string, string[]>} */
  const graph = {};
  if (topology) {
    for (const [pkg, deps] of topology.dependentsOf.entries()) {
      const fromDir = topology.nameToDir.get(pkg) || pkg;
      graph[fromDir] = Array.from(deps).map((d) => topology.nameToDir.get(d) || d);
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
      const baseRef = baseArg.slice('--base='.length);
      const out = execFileSync('git', ['-C', rootDir, 'diff', '--name-only', `${baseRef}...HEAD`], { encoding: 'utf-8' });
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

    const sampleChanges = [
      'packages/shared-types/src/workday.ts',
      'apps/mobile/src/screens/PunchScreen.tsx'
    ];

    const affected = calculateAffectedNodes(sampleChanges);

    console.log('Inputs:', sampleChanges);
    console.log('Affected nodes calculated:', affected);

    if (affected.includes('apps/web') && affected.includes('apps/api') && affected.includes('apps/mobile')) {
      console.log(`${scopeLabel()}: Self-test PASSED.`);
      process.exit(0);
    } else {
      console.error('FAILED to map cascade impact.');
      process.exit(1);
    }
    return;
  }

  const rootDir = process.cwd();
  const positionalFiles = args.filter((a) => !a.startsWith('-'));
  const changedFiles = positionalFiles.length > 0 ? positionalFiles : collectGitChangedFiles(rootDir, args);
  const report = calculateCascadeReport(changedFiles, rootDir);

  if (args.includes('--json')) {
    console.log(JSON.stringify({ changedFiles, ...report }, null, 2));
    process.exit(0);
  }

  if (args.includes('--turbo-filters')) {
    const topology = discoverWorkspaceTopology(rootDir);
    const filters = report.affected.map((dir) => `--filter=${topology?.dirToName.get(dir) || dir}`);
    console.log(filters.join(' '));
    process.exit(0);
  }

  if (report.affected.length === 0) {
    console.log(`${scopeLabel()}: No affected workspace packages detected.`);
  } else {
    console.log(`${scopeLabel()}: Affected packages (${report.affected.length}): ${report.affected.join(', ')}`);
    if (report.globalTriggerFiles.length > 0) {
      console.log(`${scopeLabel()}: Global blast radius triggered by: ${report.globalTriggerFiles.join(', ')}`);
    }
  }
  process.exit(0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  runCli();
}
