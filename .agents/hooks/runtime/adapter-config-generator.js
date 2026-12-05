/**
 * ==============================================================================
 * STNG GOVERNANCE RUNTIME — NATIVE ADAPTER CONFIG GENERATOR
 * ==============================================================================
 * Non-destructive JSON merger that binds STNG's unified hook dispatcher into:
 *   - Claude Code (.claude/settings.json)
 *   - Gemini CLI (.gemini/settings.json)
 *   - Cursor IDE (.cursor/hooks.json)
 * ==============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';

/** @param {string} filePath @returns {Record<string, any>} */
function readJsonObject(filePath) {
  if (!fs.existsSync(filePath)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** @param {string} filePath @param {Record<string, any>} data */
function writeJsonObject(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf-8');
}

/** @param {any[]} list @param {string} marker @param {any} entry @returns {any[]} */
function upsertStngHookEntry(list, marker, entry) {
  const existing = Array.isArray(list) ? list : [];
  const filtered = existing.filter((item) => !JSON.stringify(item).includes(marker));
  return [...filtered, entry];
}

/**
 * Generates or updates `.claude/settings.json` with STNG hook bindings.
 * @param {string} rootDir
 * @returns {{ target: 'claude', path: string, updated: boolean }}
 */
export function installClaudeAdapterConfig(rootDir) {
  const outPath = path.join(path.resolve(rootDir), '.claude', 'settings.json');
  const cfg = readJsonObject(outPath);
  const hooks = cfg.hooks && typeof cfg.hooks === 'object' ? { ...cfg.hooks } : {};

  hooks.SessionStart = upsertStngHookEntry(hooks.SessionStart, 'stng-hook:claude:sessionStart', {
    hooks: [{ type: 'command', command: 'node .agents/hooks/runtime/dispatcher.js --adapter=claude --event=sessionStart # stng-hook:claude:sessionStart' }]
  });
  hooks.PreToolUse = upsertStngHookEntry(hooks.PreToolUse, 'stng-hook:claude:preToolUse', {
    matcher: 'Bash|Write|Edit|MultiEdit|NotebookEdit',
    hooks: [{ type: 'command', command: 'node .agents/hooks/runtime/dispatcher.js --adapter=claude --event=preToolUse # stng-hook:claude:preToolUse' }]
  });
  hooks.PostToolUse = upsertStngHookEntry(hooks.PostToolUse, 'stng-hook:claude:postToolUse', {
    matcher: 'Write|Edit|MultiEdit',
    hooks: [{ type: 'command', command: 'node .agents/hooks/runtime/dispatcher.js --adapter=claude --event=postToolUse # stng-hook:claude:postToolUse' }]
  });

  writeJsonObject(outPath, { ...cfg, hooks });
  return { target: 'claude', path: outPath, updated: true };
}

/**
 * Generates or updates `.gemini/settings.json` with STNG hook bindings.
 * @param {string} rootDir
 * @returns {{ target: 'gemini', path: string, updated: boolean }}
 */
export function installGeminiAdapterConfig(rootDir) {
  const outPath = path.join(path.resolve(rootDir), '.gemini', 'settings.json');
  const cfg = readJsonObject(outPath);
  const hooks = cfg.hooks && typeof cfg.hooks === 'object' ? { ...cfg.hooks } : {};

  hooks.SessionStart = upsertStngHookEntry(hooks.SessionStart, 'stng-hook:gemini:sessionStart', {
    matcher: 'startup',
    hooks: [{ name: 'stng-session-start', type: 'command', command: 'node .agents/hooks/runtime/dispatcher.js --adapter=gemini --event=sessionStart # stng-hook:gemini:sessionStart' }]
  });
  hooks.BeforeTool = upsertStngHookEntry(hooks.BeforeTool, 'stng-hook:gemini:preToolUse', {
    matcher: 'run_shell_command|write_file|replace',
    hooks: [{ name: 'stng-before-tool', type: 'command', command: 'node .agents/hooks/runtime/dispatcher.js --adapter=gemini --event=preToolUse # stng-hook:gemini:preToolUse' }]
  });
  hooks.AfterTool = upsertStngHookEntry(hooks.AfterTool, 'stng-hook:gemini:postToolUse', {
    matcher: 'write_file|replace',
    hooks: [{ name: 'stng-after-tool', type: 'command', command: 'node .agents/hooks/runtime/dispatcher.js --adapter=gemini --event=postToolUse # stng-hook:gemini:postToolUse' }]
  });

  writeJsonObject(outPath, { ...cfg, hooks });
  return { target: 'gemini', path: outPath, updated: true };
}

/**
 * Generates or updates `.cursor/hooks.json` with STNG hook bindings.
 * @param {string} rootDir
 * @returns {{ target: 'cursor', path: string, updated: boolean }}
 */
export function installCursorAdapterConfig(rootDir) {
  const outPath = path.join(path.resolve(rootDir), '.cursor', 'hooks.json');
  const cfg = readJsonObject(outPath);
  const hooks = cfg.hooks && typeof cfg.hooks === 'object' ? { ...cfg.hooks } : {};

  hooks.beforeShellExecution = upsertStngHookEntry(hooks.beforeShellExecution, 'stng-hook:cursor:preToolUse', {
    command: 'node .agents/hooks/runtime/dispatcher.js --adapter=cursor --event=preToolUse # stng-hook:cursor:preToolUse',
    failClosed: true,
    timeout: 10
  });
  hooks.afterFileEdit = upsertStngHookEntry(hooks.afterFileEdit, 'stng-hook:cursor:postToolUse', {
    command: 'node .agents/hooks/runtime/dispatcher.js --adapter=cursor --event=postToolUse # stng-hook:cursor:postToolUse'
  });

  writeJsonObject(outPath, { version: cfg.version || 1, ...cfg, hooks });
  return { target: 'cursor', path: outPath, updated: true };
}

/**
 * Installs adapter configurations for requested targets (or auto-detected directories).
 * @param {string} rootDir
 * @param {string[]} [targets]
 * @returns {Array<{ target: string, path: string, updated: boolean }>}
 */
export function installProviderAdapters(rootDir, targets = ['auto']) {
  const root = path.resolve(rootDir);
  /** @type {Set<string>} */
  const resolved = new Set();

  for (const t of targets) {
    const norm = String(t || '').trim().toLowerCase();
    if (norm === 'all') {
      resolved.add('claude');
      resolved.add('gemini');
      resolved.add('cursor');
    } else if (norm === 'auto') {
      if (fs.existsSync(path.join(root, '.claude'))) resolved.add('claude');
      if (fs.existsSync(path.join(root, '.gemini'))) resolved.add('gemini');
      if (fs.existsSync(path.join(root, '.cursor'))) resolved.add('cursor');
    } else if (norm === 'claude' || norm === 'gemini' || norm === 'cursor') {
      resolved.add(norm);
    }
  }

  /** @type {Array<{ target: string, path: string, updated: boolean }>} */
  const results = [];
  if (resolved.has('claude')) results.push(installClaudeAdapterConfig(root));
  if (resolved.has('gemini')) results.push(installGeminiAdapterConfig(root));
  if (resolved.has('cursor')) results.push(installCursorAdapterConfig(root));
  return results;
}

/**
 * Inspects which provider adapter config files are currently wired with STNG.
 * @param {string} rootDir
 * @returns {Array<{ target: string, path: string, exists: boolean, wired: boolean }>}
 */
export function getAdapterStatus(rootDir) {
  const root = path.resolve(rootDir);
  const checks = [
    { target: 'claude', rel: '.claude/settings.json' },
    { target: 'gemini', rel: '.gemini/settings.json' },
    { target: 'cursor', rel: '.cursor/hooks.json' },
    { target: 'antigravity', rel: '.agents/hooks.json' }
  ];
  return checks.map((c) => {
    const full = path.join(root, c.rel);
    const exists = fs.existsSync(full);
    let wired = false;
    if (exists) {
      try {
        const raw = fs.readFileSync(full, 'utf-8');
        wired = raw.includes('stng-hook:') || raw.includes('stng-governance-core');
      } catch {
        wired = false;
      }
    }
    return { target: c.target, path: full, exists, wired };
  });
}
