/**
 * ==============================================================================
 * STNG GOVERNANCE RUNTIME — MONOREPO WORKSPACE TOPOLOGY DISCOVERY
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { loadPolicyConfig, matchGlob } from './policy-loader.js';

const SKIP_SCAN_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.turbo', '.agents', 'coverage']);

/**
 * @typedef {{
 *   dirToName: Map<string, string>,
 *   nameToDir: Map<string, string>,
 *   dependentsOf: Map<string, Set<string>>
 * }} WorkspaceTopology
 */

/** @param {string} raw @returns {any | null} */
function parseJsoncSafe(raw) {
  try {
    return JSON.parse(raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''));
  } catch {
    return null;
  }
}

/** @param {string} root @returns {string[]} */
function readPnpmWorkspaceGlobs(root) {
  const wsYaml = path.join(root, 'pnpm-workspace.yaml');
  if (!fs.existsSync(wsYaml)) return [];
  try {
    const globs = [];
    let inPackages = false;
    for (const line of fs.readFileSync(wsYaml, 'utf-8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      if (/^packages\s*:/.test(trimmed)) { inPackages = true; continue; }
      if (!inPackages) continue;
      if (/^[A-Za-z0-9_-]+\s*:/.test(trimmed) && !trimmed.startsWith('-')) break;
      const m = trimmed.match(/^-\s*['"]?([^'"]+)['"]?$/);
      if (m && m[1]) globs.push(m[1].trim());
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

/** @param {string} root @param {string[]} globs */
function expandWorkspacePackageDirs(root, globs) {
  const includes = globs.filter((g) => !g.startsWith('!'));
  const excludes = globs.filter((g) => g.startsWith('!')).map((g) => g.slice(1));
  /** @type {Map<string, { relPath: string, fullPath: string, pkgJsonPath: string }>} */
  const found = new Map();

  /** @param {string} dir @param {number} depth */
  const walk = (dir, depth) => {
    if (depth > 5) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    const rel = path.relative(root, dir).replace(/\\/g, '/');
    const pkgJson = path.join(dir, 'package.json');
    if (rel && fs.existsSync(pkgJson) && matchGlob(rel, includes) && !matchGlob(rel, excludes)) {
      found.set(rel, { relPath: rel, fullPath: dir, pkgJsonPath: pkgJson });
    }
    for (const ent of entries) {
      if (ent.isDirectory() && !SKIP_SCAN_DIRS.has(ent.name)) walk(path.join(dir, ent.name), depth + 1);
    }
  };
  walk(root, 0);
  return Array.from(found.values());
}

/** @param {string} root */
function collectFallbackDirs(root) {
  /** @type {Array<{ relPath: string, fullPath: string, pkgJsonPath: string }>} */
  const dirs = [];
  for (const cand of ['apps', 'packages', 'libs', 'services', 'modules']) {
    const parent = path.join(root, cand);
    if (!fs.existsSync(parent) || !fs.statSync(parent).isDirectory()) continue;
    for (const child of fs.readdirSync(parent)) {
      const fullChild = path.join(parent, child);
      const pkgJson = path.join(fullChild, 'package.json');
      if (fs.existsSync(pkgJson)) dirs.push({ relPath: path.posix.join(cand, child), fullPath: fullChild, pkgJsonPath: pkgJson });
    }
  }
  return dirs;
}

/** @param {string} root @param {Array<{ relPath: string, fullPath: string, pkgJsonPath: string }>} pkgDirs @param {Map<string, string>} dirToName @param {Map<string, string[]>} pkgDeps */
function mergeTsconfigRefs(root, pkgDirs, dirToName, pkgDeps) {
  for (const item of pkgDirs) {
    const pkgName = dirToName.get(item.relPath);
    const tscPath = path.join(item.fullPath, 'tsconfig.json');
    if (!pkgName || !fs.existsSync(tscPath)) continue;
    try {
      const tsc = parseJsoncSafe(fs.readFileSync(tscPath, 'utf-8'));
      if (!tsc || !Array.isArray(tsc.references)) continue;
      const currentDeps = pkgDeps.get(pkgName) || [];
      for (const ref of tsc.references) {
        if (!ref || typeof ref.path !== 'string') continue;
        const refRel = path.relative(root, path.resolve(item.fullPath, ref.path)).replace(/\\/g, '/').replace(/\/tsconfig\.json$/, '');
        const targetPkg = dirToName.get(refRel);
        if (targetPkg && !currentDeps.includes(targetPkg)) currentDeps.push(targetPkg);
      }
      pkgDeps.set(pkgName, currentDeps);
    } catch { /* ignore unreadable tsconfig.json */ }
  }
}

/** @param {string} root @param {Map<string, string>} dirToName @param {Map<string, string>} nameToDir @param {Map<string, Set<string>>} dependentsOf */
function mergeCustomEdges(root, dirToName, nameToDir, dependentsOf) {
  for (const edge of loadPolicyConfig(root).cascade.customEdges) {
    if (!edge || typeof edge.from !== 'string' || !Array.isArray(edge.affects)) continue;
    const fromDir = edge.from.replace(/^\.\//, '').replace(/\\/g, '/');
    const fromName = dirToName.get(fromDir) || fromDir;
    if (!dirToName.has(fromDir)) { dirToName.set(fromDir, fromName); nameToDir.set(fromName, fromDir); }
    let set = dependentsOf.get(fromName);
    if (!set) { set = new Set(); dependentsOf.set(fromName, set); }
    for (const target of edge.affects) {
      const targetDir = String(target).replace(/^\.\//, '').replace(/\\/g, '/');
      const targetName = dirToName.get(targetDir) || targetDir;
      if (!dirToName.has(targetDir)) { dirToName.set(targetDir, targetName); nameToDir.set(targetName, targetDir); }
      set.add(targetName);
    }
  }
}

/**
 * Discovers monorepo package directories and builds a dependency DAG.
 * @param {string} [rootDir]
 * @returns {WorkspaceTopology|null}
 */
export function discoverWorkspaceTopology(rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  const globs = readWorkspaceGlobs(root);
  const pkgDirs = globs.length > 0 ? expandWorkspacePackageDirs(root, globs) : collectFallbackDirs(root);
  const resolvedDirs = pkgDirs.length > 0 ? pkgDirs : collectFallbackDirs(root);
  if (resolvedDirs.length === 0) return null;

  /** @type {Map<string, string>} */
  const dirToName = new Map();
  /** @type {Map<string, string>} */
  const nameToDir = new Map();
  /** @type {Map<string, string[]>} */
  const pkgDeps = new Map();

  for (const item of resolvedDirs) {
    try {
      const data = JSON.parse(fs.readFileSync(item.pkgJsonPath, 'utf-8'));
      const pkgName = data.name || item.relPath;
      dirToName.set(item.relPath, pkgName);
      nameToDir.set(pkgName, item.relPath);
      pkgDeps.set(pkgName, Object.keys({ ...(data.dependencies || {}), ...(data.devDependencies || {}), ...(data.peerDependencies || {}), ...(data.optionalDependencies || {}) }));
    } catch { /* fallback: skip malformed package.json in workspace scan */ }
  }

  mergeTsconfigRefs(root, resolvedDirs, dirToName, pkgDeps);

  /** @type {Map<string, Set<string>>} */
  const dependentsOf = new Map();
  for (const [pkgName, deps] of pkgDeps.entries()) {
    for (const dep of deps) {
      if (!nameToDir.has(dep)) continue;
      let set = dependentsOf.get(dep);
      if (!set) { set = new Set(); dependentsOf.set(dep, set); }
      set.add(pkgName);
    }
  }
  mergeCustomEdges(root, dirToName, nameToDir, dependentsOf);

  return { dirToName, nameToDir, dependentsOf };
}
