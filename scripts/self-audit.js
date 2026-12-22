#!/usr/bin/env node
/**
 * ==============================================================================
 * STNG SELF-AUDIT (Zero Self-Warnings Enforcement)
 * ==============================================================================
 * Runs STNG's own post-edit-policy-check across index.js, bin/**, scripts/**,
 * and .agents/hooks/**, requiring 0 errors and 0 warnings.
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { checkFilePolicy } from '../.agents/hooks/post-edit-policy-check.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** @param {string} dir @param {string[]} out */
function collectJs(dir, out) {
  if (!fs.existsSync(dir)) return;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) collectJs(full, out);
    else if (ent.isFile() && ent.name.endsWith('.js')) out.push(full);
  }
}

const files = [path.join(ROOT, 'index.js')];
for (const d of ['bin', 'scripts', '.agents/hooks']) {
  collectJs(path.join(ROOT, d), files);
}

let totalIssues = 0;
for (const file of files) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  const content = fs.readFileSync(file, 'utf-8');
  const issues = checkFilePolicy(rel, content, { allowTailwind: true });
  for (const iss of issues) {
    totalIssues++;
    console.error(`[${iss.severity}] ${rel} (${iss.ruleId}): ${iss.message}`);
  }
}

if (totalIssues > 0) {
  console.error(`\n[SELF-AUDIT FAILED]: ${totalIssues} issue(s) found across ${files.length} files.`);
  process.exit(1);
}

console.log(`[SELF-AUDIT PASSED]: 0 errors and 0 warnings across ${files.length} STNG runtime files.`);
process.exit(0);
