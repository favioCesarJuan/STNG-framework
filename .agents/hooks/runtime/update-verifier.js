/**
 * ==============================================================================
 * STNG GOVERNANCE RUNTIME — SHA-256 INTEGRITY MANIFEST VERIFIER
 * ==============================================================================
 * Computes and verifies SHA-256 checksums for all deployable governance assets
 * (.agents/hooks, rules, roles, git-hooks, skills, hooks.json) to prevent
 * unverified supply-chain tampering during updates.
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const MANIFEST_REL_PATH = '.agents/integrity-manifest.json';
const TRACKED_SUBDIRS = ['hooks', 'rules', 'roles', 'git-hooks', 'skills'];

/** @param {string} filePath @returns {string} */
export function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

/**
 * Collects all tracked governance files relative to `rootDir`.
 * @param {string} rootDir
 * @returns {string[]}
 */
export function listTrackedGovernanceFiles(rootDir) {
  const root = path.resolve(rootDir);
  /** @type {string[]} */
  const files = [];

  const hooksJson = path.join(root, '.agents', 'hooks.json');
  if (fs.existsSync(hooksJson)) files.push('.agents/hooks.json');

  for (const sub of TRACKED_SUBDIRS) {
    const dir = path.join(root, '.agents', sub);
    if (!fs.existsSync(dir)) continue;
    for (const ent of fs.readdirSync(dir, { recursive: true })) {
      const relSub = ent.toString().replace(/\\/g, '/');
      const full = path.join(dir, relSub);
      try {
        if (fs.statSync(full).isFile()) {
          files.push(`.agents/${sub}/${relSub}`);
        }
      } catch {
        /* ignore transient entry removed during scan */
      }
    }
  }

  return files.sort();
}

/**
 * Builds an integrity manifest object for `rootDir`.
 * @param {string} rootDir
 * @returns {{ schemaVersion: number, version: string, generatedAt: string, files: Record<string, string> }}
 */
export function buildIntegrityManifest(rootDir) {
  const root = path.resolve(rootDir);
  let version = '0.0.0';
  try {
    version = String(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf-8')).version || version);
  } catch {
    /* fallback: version stays 0.0.0 when package.json is absent */
  }

  /** @type {Record<string, string>} */
  const files = {};
  for (const rel of listTrackedGovernanceFiles(root)) {
    files[rel] = sha256File(path.join(root, rel));
  }

  return {
    schemaVersion: 1,
    version,
    generatedAt: new Date().toISOString(),
    files
  };
}

/**
 * Verifies all tracked governance files against `.agents/integrity-manifest.json`.
 * @param {string} rootDir
 * @returns {{ passed: boolean, reason?: string, checked: number }}
 */
export function verifyIntegrityManifest(rootDir) {
  const root = path.resolve(rootDir);
  const manifestPath = path.join(root, MANIFEST_REL_PATH);
  if (!fs.existsSync(manifestPath)) {
    return { passed: false, reason: 'INTEGRITY_MANIFEST_MISSING: .agents/integrity-manifest.json not found.', checked: 0 };
  }

  /** @type {{ files?: Record<string, string> }} */
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
  } catch (err) {
    return {
      passed: false,
      reason: `INTEGRITY_MANIFEST_INVALID: ${err instanceof Error ? err.message : String(err)}`,
      checked: 0
    };
  }

  const expected = manifest?.files;
  if (!expected || typeof expected !== 'object') {
    return { passed: false, reason: 'INTEGRITY_MANIFEST_INVALID: missing files map.', checked: 0 };
  }

  const actualFiles = listTrackedGovernanceFiles(root);
  for (const rel of actualFiles) {
    if (!(rel in expected)) {
      return { passed: false, reason: `INTEGRITY_UNLISTED_FILE: ${rel} is not covered by integrity manifest.`, checked: actualFiles.length };
    }
    const actualHash = sha256File(path.join(root, rel));
    if (actualHash !== expected[rel]) {
      return { passed: false, reason: `INTEGRITY_MISMATCH: SHA-256 mismatch on ${rel}.`, checked: actualFiles.length };
    }
  }

  for (const rel of Object.keys(expected)) {
    if (!fs.existsSync(path.join(root, rel))) {
      return { passed: false, reason: `INTEGRITY_MISSING_FILE: ${rel} listed in manifest but absent.`, checked: actualFiles.length };
    }
  }

  return { passed: true, checked: actualFiles.length };
}
