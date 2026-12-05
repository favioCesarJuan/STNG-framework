#!/usr/bin/env node
/**
 * ==============================================================================
 * STNG-FRAMEWORK: AUTOMATED DOCUMENTATION & CONTRACT GOVERNANCE CHECKER
 * ==============================================================================
 * Verifies:
 *   1. Version sync (package.json <-> CHANGELOG.md <-> MANUAL*.md <-> SECURITY.md)
 *   2. Hook inventory parity (.agents/hooks.json <-> disk <-> HOOKS_GUIDE.md <-> README*.md)
 *   3. CLI command parity (bin/stng.js <-> MANUAL*.md)
 *   4. Public API <-> TypeScript declarations parity (index.js <-> types/index.d.ts)
 *   5. Hook portability ADR (no relative imports to types/ or scripts/ in .agents/hooks/**)
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** @param {string} rel @returns {string} */
function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf-8');
}

async function main() {
  /** @type {string[]} */
  const errors = [];

  // 1. Version sync
  const pkg = JSON.parse(read('package.json'));
  const version = String(pkg.version || '');
  const changelog = read('CHANGELOG.md');
  const clMatch = changelog.match(/^## \[(\d+\.\d+\.\d+)\]/m);
  if (!clMatch || clMatch[1] !== version) {
    errors.push(`CHANGELOG.md top version (${clMatch?.[1] || 'missing'}) does not match package.json (${version}).`);
  }

  for (const manual of ['MANUAL.md', 'MANUAL.es.md']) {
    const content = read(manual);
    if (!content.includes(`v${version}`)) {
      errors.push(`${manual} does not reference current version v${version}.`);
    }
  }

  const sec = read('SECURITY.md');
  const major = version.split('.')[0];
  if (!sec.includes(`${major}.x`) && !sec.includes(version)) {
    errors.push(`SECURITY.md does not list ${major}.x as supported.`);
  }

  // 2. Hook inventory parity
  const hooksJson = JSON.parse(read('.agents/hooks.json'));
  const hooksGuide = read('docs/HOOKS_GUIDE.md');
  const readmeEn = read('README.md');
  const readmeEs = read('README.es.md');

  for (const h of hooksJson.hooks || []) {
    const hookFile = path.basename(String(h.path || ''));
    if (!fs.existsSync(path.join(ROOT, h.path))) {
      errors.push(`Missing hook file declared in .agents/hooks.json: ${h.path}`);
    }
    if (!hooksGuide.includes(hookFile)) {
      errors.push(`Hook ${hookFile} missing from docs/HOOKS_GUIDE.md`);
    }
    if (!readmeEn.includes(hookFile)) {
      errors.push(`Hook ${hookFile} missing from README.md`);
    }
    if (!readmeEs.includes(hookFile)) {
      errors.push(`Hook ${hookFile} missing from README.es.md`);
    }
  }

  // 3. CLI command parity
  const expectedCliCmds = [
    'init', 'hook', 'adapters', 'cascade', 'guard', 'policy', 'legal',
    'app-store', 'style', 'commit-check', 'theme', 'scan-skill',
    'cve-check', 'circuit:reset', 'audit-stats', 'audit-fp', 'advise',
    'update', 'auto-update', 'demo', 'test'
  ];
  const stngSrc = read('bin/stng.js');
  const manualEn = read('MANUAL.md');
  const manualEs = read('MANUAL.es.md');
  for (const cmd of expectedCliCmds) {
    if (!stngSrc.includes(`case '${cmd}':`)) {
      errors.push(`Expected CLI command '${cmd}' missing from bin/stng.js`);
    }
    if (!manualEn.includes(`stng ${cmd}`)) {
      errors.push(`CLI command 'stng ${cmd}' missing from MANUAL.md`);
    }
    if (!manualEs.includes(`stng ${cmd}`)) {
      errors.push(`CLI command 'stng ${cmd}' missing from MANUAL.es.md`);
    }
  }

  // 4. API <-> TypeScript declarations parity
  const apiMod = await import(path.join(ROOT, 'index.js'));
  const dts = read('types/index.d.ts');
  for (const sym of Object.keys(apiMod)) {
    const declRe = new RegExp(`export\\s+(?:const|function)\\s+${sym}\\b`);
    if (!declRe.test(dts)) {
      errors.push(`Public export '${sym}' in index.js is missing from types/index.d.ts`);
    }
  }

  // 5. Hook portability ADR check
  const hooksDir = path.join(ROOT, '.agents/hooks');
  for (const ent of fs.readdirSync(hooksDir, { recursive: true })) {
    const rel = ent.toString().replace(/\\/g, '/');
    if (!rel.endsWith('.js')) continue;
    const content = fs.readFileSync(path.join(hooksDir, rel), 'utf-8');
    if (content.includes('types/index.d.ts') || /from\s+['"][^'"]*scripts\//.test(content)) {
      errors.push(`Portability ADR violation in .agents/hooks/${rel}: external relative reference detected.`);
    }
  }

  if (errors.length > 0) {
    console.error('[DOCS VERIFY FAILED]:');
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  console.log(`[DOCS VERIFY]: All documentation, version (v${version}), CLI, hook, and API parity checks PASSED.`);
  process.exit(0);
}

main();
