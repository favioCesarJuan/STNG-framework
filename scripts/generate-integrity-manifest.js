#!/usr/bin/env node
/**
 * Generates `.agents/integrity-manifest.json` with SHA-256 checksums for all
 * tracked governance assets.
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { buildIntegrityManifest } from '../.agents/hooks/runtime/update-verifier.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = buildIntegrityManifest(ROOT);
const outPath = path.join(ROOT, '.agents', 'integrity-manifest.json');
fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2) + '\n', 'utf-8');
console.log(`[INTEGRITY MANIFEST]: Wrote ${Object.keys(manifest.files).length} SHA-256 checksums to .agents/integrity-manifest.json (v${manifest.version}).`);
