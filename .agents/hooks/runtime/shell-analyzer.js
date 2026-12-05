/**
 * ==============================================================================
 * STNG GOVERNANCE RUNTIME — POSIX SHELL LEXER & ANALYZER
 * ==============================================================================
 * Zero-dependency command tokenizer that normalizes quotes, backslash escapes,
 * wrapper prefixes (sudo/env/command/nohup), subshell payloads (sh -c, $(...)),
 * process substitutions (<(curl ...)), and output redirections (> / >> / tee).
 * ==============================================================================
 */

import path from 'node:path';

const TRANSPARENT_WRAPPERS = new Set(['sudo', 'command', 'nohup', 'nice', 'time', 'exec']);
const SHELL_INTERPRETERS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);

/**
 * Tokenizes a shell command respecting single/double quotes and backslash escapes.
 * @param {string} input
 * @returns {string[]}
 */
export function tokenizeShell(input = '') {
  /** @type {string[]} */
  const tokens = [];
  let current = '';
  let quote = '';
  let hasToken = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote === "'") {
      if (ch === "'") { quote = ''; hasToken = true; }
      else { current += ch; hasToken = true; }
      continue;
    }
    if (quote === '"') {
      if (ch === '\\' && i + 1 < input.length) {
        current += input[i + 1];
        i++;
        hasToken = true;
        continue;
      }
      if (ch === '"') { quote = ''; hasToken = true; }
      else { current += ch; hasToken = true; }
      continue;
    }
    if (ch === '\\' && i + 1 < input.length) {
      current += input[i + 1];
      i++;
      hasToken = true;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      hasToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }
    if (ch === ';' || ch === '|' || ch === '&' || ch === '>') {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      const next = input[i + 1];
      if ((ch === '|' && next === '|') || (ch === '&' && next === '&') || (ch === '>' && next === '>')) {
        tokens.push(ch + next);
        i++;
      } else {
        tokens.push(ch);
      }
      continue;
    }
    current += ch;
    hasToken = true;
  }
  if (hasToken) tokens.push(current);
  return tokens;
}

/**
 * Splits a command string into pipeline/chain segments and extracts nested subshell scripts.
 * @param {string} command
 * @returns {{ segments: string[], normalizedCommands: string[][], redirectionTargets: string[], subCommands: string[] }}
 */
export function analyzeShellCommand(command = '') {
  const raw = String(command || '');
  /** @type {string[]} */
  const subCommands = [];

  // Extract $(...) and backtick substitutions
  const cmdSubRe = /\$\(([^)]+)\)|`([^`]+)`/g;
  let subMatch;
  while ((subMatch = cmdSubRe.exec(raw)) !== null) {
    const inner = (subMatch[1] || subMatch[2] || '').trim();
    if (inner) subCommands.push(inner);
  }

  // Extract process substitution <(cmd)
  const procSubRe = /<\(\s*([^)]+)\)/g;
  while ((subMatch = procSubRe.exec(raw)) !== null) {
    const inner = (subMatch[1] || '').trim();
    if (inner) subCommands.push(inner);
  }

  const tokens = tokenizeShell(raw);
  /** @type {string[][]} */
  const rawSegments = [];
  /** @type {string[]} */
  let cur = [];

  for (const tok of tokens) {
    if (tok === '&&' || tok === '||' || tok === ';' || tok === '|') {
      if (cur.length > 0) {
        rawSegments.push(cur);
        cur = [];
      }
    } else {
      cur.push(tok);
    }
  }
  if (cur.length > 0) rawSegments.push(cur);

  /** @type {string[][]} */
  const normalizedCommands = [];
  /** @type {string[]} */
  const redirectionTargets = [];

  for (const seg of rawSegments) {
    /** @type {string[]} */
    const cleaned = [];
    for (let i = 0; i < seg.length; i++) {
      const tok = seg[i];
      if ((tok === '>' || tok === '>>') && i + 1 < seg.length) {
        redirectionTargets.push(seg[i + 1]);
        i++;
        continue;
      }
      if (/^(?:1|2)?>>?.+/.test(tok)) {
        redirectionTargets.push(tok.replace(/^(?:1|2)?>>?/, ''));
        continue;
      }
      cleaned.push(tok);
    }

    // Strip transparent wrappers (sudo, env VAR=val, /bin/rm -> rm)
    let idx = 0;
    while (idx < cleaned.length) {
      const base = path.posix.basename(cleaned[idx]);
      if (base === 'env') {
        idx++;
        while (idx < cleaned.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(cleaned[idx]) || cleaned[idx].startsWith('-'))) {
          idx++;
        }
        continue;
      }
      if (TRANSPARENT_WRAPPERS.has(base)) {
        idx++;
        while (idx < cleaned.length && cleaned[idx].startsWith('-')) idx++;
        continue;
      }
      break;
    }

    const cmdTokens = cleaned.slice(idx);
    if (cmdTokens.length > 0) {
      cmdTokens[0] = path.posix.basename(cmdTokens[0]);
      normalizedCommands.push(cmdTokens);

      // Extract `sh -c "..."`, `bash -lc "..."`, `eval "..."`
      if (SHELL_INTERPRETERS.has(cmdTokens[0])) {
        const cIdx = cmdTokens.findIndex((t, ti) => ti > 0 && /^-[a-zA-Z]*c$/.test(t));
        if (cIdx !== -1 && cmdTokens[cIdx + 1]) {
          subCommands.push(cmdTokens[cIdx + 1]);
        }
      } else if (cmdTokens[0] === 'eval' && cmdTokens[1]) {
        subCommands.push(cmdTokens.slice(1).join(' '));
      } else if (cmdTokens[0] === 'tee') {
        for (let k = 1; k < cmdTokens.length; k++) {
          if (!cmdTokens[k].startsWith('-')) redirectionTargets.push(cmdTokens[k]);
        }
      }
    }
  }

  return {
    segments: normalizedCommands.map((c) => c.join(' ')),
    normalizedCommands,
    redirectionTargets,
    subCommands
  };
}
