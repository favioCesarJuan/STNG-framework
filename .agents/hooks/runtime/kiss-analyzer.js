/**
 * ==============================================================================
 * STNG GOVERNANCE RUNTIME — KISS COMPLEXITY & CODE STRIPPER
 * ==============================================================================
 */

import path from 'node:path';

export const KISS_DEFAULTS = {
  maxFileLines: 400,
  maxControlNesting: 4,
  maxParams: 5,
  maxFunctionLines: 80
};

export const KISS_RULES = [
  { id: 'KISS_EXCESSIVE_FILE_LENGTH', name: 'KISS Module Size Limit', message: 'Module exceeds recommended line limit. Split responsibilities into smaller cohesive modules.', severity: 'WARNING' },
  { id: 'KISS_DEEP_NESTING', name: 'KISS Shallow Control Flow', message: 'Deep control-flow nesting detected. Prefer early returns or extract small helper functions.', severity: 'WARNING' },
  { id: 'KISS_EXCESSIVE_PARAMS', name: 'KISS Narrow Function Signature', message: 'Function accepts too many positional parameters. Prefer an options object or split responsibilities.', severity: 'WARNING' },
  { id: 'KISS_LONG_FUNCTION', name: 'KISS Single-Purpose Function Length', message: 'Function exceeds recommended length. Break long routines into focused, testable helpers.', severity: 'WARNING' },
  { id: 'KISS_SWALLOWED_ERROR', name: 'KISS Explicit Failure Handling', message: 'Empty catch block swallows errors silently. Handle the failure explicitly or document intent.', severity: 'WARNING' }
];

const CODE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.go', '.rs', '.java', '.cs', '.kt', '.rb', '.php']);
const CONTROL_KEYWORDS = new Set(['if', 'else', 'for', 'while', 'switch', 'catch', 'with', 'return', 'typeof', 'delete']);

/** @param {string} code @param {number} i @param {string[]} out @returns {number} */
function skipQuotedOrRegex(code, i, out) {
  const quote = code[i];
  out.push(' ');
  i++;
  while (i < code.length) {
    const cur = code[i];
    if (cur === '\\') {
      out.push(' ');
      i++;
      if (i < code.length) { out.push(code[i] === '\n' ? '\n' : ' '); i++; }
      continue;
    }
    if (cur === quote) { out.push(' '); i++; break; }
    out.push(cur === '\n' ? '\n' : ' ');
    i++;
  }
  return i;
}

/** @param {string} code @param {number} i @param {string[]} out @returns {number} */
function skipRegexLiteral(code, i, out) {
  out.push(' ');
  i++;
  let inClass = false;
  while (i < code.length && code[i] !== '\n') {
    const cur = code[i];
    if (cur === '\\') { out.push(' '); i += 2; continue; }
    if (cur === '[') inClass = true;
    else if (cur === ']') inClass = false;
    else if (cur === '/' && !inClass) {
      out.push(' ');
      i++;
      while (i < code.length && /[a-z]/i.test(code[i])) { out.push(' '); i++; }
      break;
    }
    out.push(' ');
    i++;
  }
  return i;
}

/**
 * Replaces comments, string/template literals, and RegExp literals with spaces
 * while preserving newline positions.
 * @param {string} [code]
 * @returns {string}
 */
export function stripCommentsAndStrings(code = '') {
  const len = code.length;
  const out = [];
  let i = 0;

  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];
    if (ch === '/' && next === '*') {
      out.push(' ', ' ');
      i += 2;
      while (i < len && !(code[i] === '*' && code[i + 1] === '/')) { out.push(code[i] === '\n' ? '\n' : ' '); i++; }
      if (i < len) { out.push(' ', ' '); i += 2; }
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < len && code[i] !== '\n') { out.push(' '); i++; }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { i = skipQuotedOrRegex(code, i, out); continue; }
    if (ch === '/' && next !== '/' && next !== '*') {
      const prevNonSpace = out.slice(-24).join('').trimEnd().slice(-1);
      if (!prevNonSpace || '=([,:;!&|?{}~+-'.includes(prevNonSpace)) { i = skipRegexLiteral(code, i, out); continue; }
    }
    out.push(ch);
    i++;
  }
  return out.join('');
}

/** @param {string} text @param {number} openIdx @returns {string} */
export function extractBalancedParens(text, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')') {
      depth--;
      if (depth === 0) return text.slice(openIdx + 1, i);
    }
  }
  return '';
}

/** @param {string} [paramText] @returns {number} */
function countTopLevelParams(paramText = '') {
  const trimmed = paramText.trim();
  if (!trimmed) return 0;
  let count = 1;
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  let angle = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    const prev = trimmed[i - 1];
    const next = trimmed[i + 1];
    if (ch === '(') paren++;
    else if (ch === ')') paren = Math.max(0, paren - 1);
    else if (ch === '[') bracket++;
    else if (ch === ']') bracket = Math.max(0, bracket - 1);
    else if (ch === '{') brace++;
    else if (ch === '}') brace = Math.max(0, brace - 1);
    else if (ch === '<' && next !== '=' && prev !== '=') angle++;
    else if (ch === '>' && prev !== '=' && angle > 0) angle--;
    else if (ch === ',' && paren === 0 && bracket === 0 && brace === 0 && angle === 0) count++;
  }
  return count;
}

/** @param {string} stripped @returns {number} */
function measureMaxParams(stripped) {
  let maxObservedParams = 0;
  const sigRegex = /(?:^|[^\w$.])(?:function\b\s*[A-Za-z0-9_$]*|def\s+[A-Za-z0-9_]+|(?:const|let|var)\s+[A-Za-z0-9_$]+\s*=\s*(?:async\s*)?|(?:(?:export|public|private|protected|static|async)\s+)+([A-Za-z_$][A-Za-z0-9_$]*))\s*\(/g;
  let sigMatch;
  while ((sigMatch = sigRegex.exec(stripped)) !== null) {
    const methodName = sigMatch[1];
    if (methodName && CONTROL_KEYWORDS.has(methodName)) continue;
    const openParenIdx = stripped.indexOf('(', sigMatch.index + sigMatch[0].length - 1);
    if (openParenIdx === -1) continue;
    const paramText = extractBalancedParens(stripped, openParenIdx);
    const afterParen = stripped.slice(openParenIdx + paramText.length + 2).trimStart();
    if (!/^(?:\{|=>|:)/.test(afterParen)) continue;
    const paramCount = countTopLevelParams(paramText);
    if (paramCount > maxObservedParams) maxObservedParams = paramCount;
  }
  return maxObservedParams;
}

/** @param {string} stripped @returns {{ maxObservedNesting: number, maxObservedFnLines: number }} */
function measureNestingAndFnLength(stripped) {
  const lines = stripped.split(/\r?\n/);
  let braceDepth = 0;
  /** @type {number[]} */
  const controlStack = [];
  /** @type {Array<{ startLine: number, openDepth: number }>} */
  const fnStack = [];
  let maxObservedNesting = 0;
  let maxObservedFnLines = 0;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    let pendingControl = /(?:^|[^\w$.])(?:if|for|while|switch|try|catch)\b/.test(line);
    const hasFnSyntax = /(?:^|[^\w$.])(?:function\b|=>\s*\{)/.test(line) || /^\s*(?:(?:export|public|private|protected|static|async)\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*\([^;]*\)\s*(?::[^{;]+)?\{/.test(line);
    let pendingFn = hasFnSyntax && !/^\s*(?:else\s+)?(?:if|for|while|switch|try|catch)\b/.test(line);

    for (let j = 0; j < line.length; j++) {
      if (line[j] === '{') {
        braceDepth++;
        if (pendingControl) { controlStack.push(braceDepth); pendingControl = false; maxObservedNesting = Math.max(maxObservedNesting, controlStack.length); }
        if (pendingFn) { fnStack.push({ startLine: idx + 1, openDepth: braceDepth }); pendingFn = false; }
      } else if (line[j] === '}') {
        braceDepth = Math.max(0, braceDepth - 1);
        while (controlStack.length > 0 && controlStack[controlStack.length - 1] > braceDepth) controlStack.pop();
        while (fnStack.length > 0 && fnStack[fnStack.length - 1].openDepth > braceDepth) {
          const fn = fnStack.pop();
          if (fn) maxObservedFnLines = Math.max(maxObservedFnLines, (idx + 1) - fn.startLine + 1);
        }
      }
    }
  }
  return { maxObservedNesting, maxObservedFnLines };
}

/**
 * Runs deterministic KISS simplicity & complexity heuristics on code content.
 * @param {string} filePath
 * @param {string} [content]
 * @param {{ maxFileLines?: number, maxControlNesting?: number, maxParams?: number, maxFunctionLines?: number }} [options]
 * @returns {Array<{ ruleId: string, ruleName: string, message: string, severity: string, file: string }>}
 */
export function evaluateKissHeuristics(filePath, content = '', options = {}) {
  const normalized = String(filePath || '').replace(/\\/g, '/').toLowerCase();
  if (normalized.endsWith('.d.ts')) return [];
  const ext = path.extname(normalized);
  if (ext && !CODE_EXTENSIONS.has(ext)) return [];

  const maxFileLines = options.maxFileLines ?? KISS_DEFAULTS.maxFileLines;
  const maxControlNesting = options.maxControlNesting ?? KISS_DEFAULTS.maxControlNesting;
  const maxParams = options.maxParams ?? KISS_DEFAULTS.maxParams;
  const maxFunctionLines = options.maxFunctionLines ?? KISS_DEFAULTS.maxFunctionLines;
  /** @type {Array<{ ruleId: string, ruleName: string, message: string, severity: string, file: string }>} */
  const issues = [];

  const pushIssue = (/** @type {string} */ ruleId, /** @type {string} */ detail) => {
    const rule = KISS_RULES.find(r => r.id === ruleId);
    if (rule) issues.push({ ruleId: rule.id, ruleName: rule.name, message: detail ? `${rule.message} (${detail})` : rule.message, severity: rule.severity, file: filePath });
  };

  const nonEmptyLines = content.split(/\r?\n/).filter(l => l.trim().length > 0).length;
  if (nonEmptyLines > maxFileLines) pushIssue('KISS_EXCESSIVE_FILE_LENGTH', `${nonEmptyLines} > ${maxFileLines} non-empty lines`);
  if (/\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/.test(content)) pushIssue('KISS_SWALLOWED_ERROR', 'empty catch block');

  const stripped = stripCommentsAndStrings(content);
  const maxObservedParams = measureMaxParams(stripped);
  if (maxObservedParams > maxParams) pushIssue('KISS_EXCESSIVE_PARAMS', `${maxObservedParams} > ${maxParams} params`);
  if (ext === '.py') return issues;

  const { maxObservedNesting, maxObservedFnLines } = measureNestingAndFnLength(stripped);
  if (maxObservedNesting > maxControlNesting) pushIssue('KISS_DEEP_NESTING', `depth ${maxObservedNesting} > ${maxControlNesting}`);
  if (maxObservedFnLines > maxFunctionLines) pushIssue('KISS_LONG_FUNCTION', `${maxObservedFnLines} > ${maxFunctionLines} lines`);
  return issues;
}
