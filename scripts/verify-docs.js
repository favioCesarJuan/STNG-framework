#!/usr/bin/env node
/**
 * ==============================================================================
 * STNG-FRAMEWORK: AUTOMATED DOCUMENTATION, INTEGRITY & CONTRACT CHECKER
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { verifyIntegrityManifest } from '../.agents/hooks/runtime/update-verifier.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** @param {string} rel @returns {string} */
function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf-8');
}

/** @param {string[]} errors @param {string} version */
function verifyVersionSync(errors, version) {
  const clMatch = read('CHANGELOG.md').match(/^## \[(\d+\.\d+\.\d+)\]/m);
  if (!clMatch || clMatch[1] !== version) {
    errors.push(`CHANGELOG.md top version (${clMatch?.[1] || 'missing'}) does not match package.json (${version}).`);
  }
  for (const manual of ['MANUAL.md', 'MANUAL.es.md']) {
    if (!read(manual).includes(`v${version}`)) errors.push(`${manual} does not reference current version v${version}.`);
  }
  const major = version.split('.')[0];
  if (!read('SECURITY.md').includes(`${major}.x`) && !read('SECURITY.md').includes(version)) {
    errors.push(`SECURITY.md does not list ${major}.x as supported.`);
  }
}

/** @param {string[]} errors */
function verifyHookInventory(errors) {
  const hooksJson = JSON.parse(read('.agents/hooks.json'));
  const hooksGuide = read('docs/HOOKS_GUIDE.md');
  const readmeEn = read('README.md');
  const readmeEs = read('README.es.md');
  for (const h of hooksJson.hooks || []) {
    const hookFile = path.basename(String(h.path || ''));
    if (!fs.existsSync(path.join(ROOT, h.path))) errors.push(`Missing hook file: ${h.path}`);
    if (!hooksGuide.includes(hookFile)) errors.push(`Hook ${hookFile} missing from docs/HOOKS_GUIDE.md`);
    if (!readmeEn.includes(hookFile)) errors.push(`Hook ${hookFile} missing from README.md`);
    if (!readmeEs.includes(hookFile)) errors.push(`Hook ${hookFile} missing from README.es.md`);
  }
}

/** @param {string[]} errors */
function verifyCliParity(errors) {
  const cmds = [
    'init', 'hook', 'adapters', 'cascade', 'guard', 'policy', 'legal',
    'app-store', 'style', 'commit-check', 'theme', 'scan-skill',
    'cve-check', 'circuit:reset', 'audit-stats', 'audit-fp', 'advise',
    'update', 'auto-update', 'demo', 'test'
  ];
  const stngSrc = read('bin/stng.js');
  const manualEn = read('MANUAL.md');
  const manualEs = read('MANUAL.es.md');
  for (const cmd of cmds) {
    if (!stngSrc.includes(`case '${cmd}':`)) errors.push(`CLI command '${cmd}' missing from bin/stng.js`);
    if (!manualEn.includes(`stng ${cmd}`)) errors.push(`CLI command 'stng ${cmd}' missing from MANUAL.md`);
    if (!manualEs.includes(`stng ${cmd}`)) errors.push(`CLI command 'stng ${cmd}' missing from MANUAL.es.md`);
  }
}

/** @param {string[]} errors */
async function verifyApiAndPortability(errors) {
  const apiMod = await import(path.join(ROOT, 'index.js'));
  const dts = read('types/index.d.ts');
  for (const sym of Object.keys(apiMod)) {
    if (!new RegExp(`export\\s+(?:const|function)\\s+${sym}\\b`).test(dts)) {
      errors.push(`Public export '${sym}' in index.js is missing from types/index.d.ts`);
    }
  }
  const hooksDir = path.join(ROOT, '.agents/hooks');
  for (const ent of fs.readdirSync(hooksDir, { recursive: true })) {
    const rel = ent.toString().replace(/\\/g, '/');
    if (!rel.endsWith('.js')) continue;
    const content = fs.readFileSync(path.join(hooksDir, rel), 'utf-8');
    if (content.includes('types/index.d.ts') || /from\s+['"][^'"]*scripts\//.test(content)) {
      errors.push(`Portability ADR violation in .agents/hooks/${rel}.`);
    }
  }
}

async function main() {
  /** @type {string[]} */
  const errors = [];
  const version = String(JSON.parse(read('package.json')).version || '');
  verifyVersionSync(errors, version);
  verifyHookInventory(errors);
  verifyCliParity(errors);
  await verifyApiAndPortability(errors);

  const manifestRes = verifyIntegrityManifest(ROOT);
  if (!manifestRes.passed) {
    errors.push(manifestRes.reason || 'Integrity manifest check failed.');
  }

  if (errors.length > 0) {
    console.error('[DOCS VERIFY FAILED]:');
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }
  console.log(`[DOCS VERIFY]: All documentation, version (v${version}), integrity manifest, CLI, hook, and API parity checks PASSED.`);
  process.exit(0);
}

main();
