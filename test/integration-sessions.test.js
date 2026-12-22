/**
 * ==============================================================================
 * STNG-FRAMEWORK: END-TO-END SESSION, POLICY, CASCADE & TELEMETRY SUITE
 * ==============================================================================
 * Simulates real multi-provider agent sessions via subprocesses (spawnSync)
 * and verifies adaptive policies, Monorepo Cascade v2, and JSONL telemetry.
 * ==============================================================================
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkFilePolicyWithReport } from '../.agents/hooks/post-edit-policy-check.js';
import { calculateCascadeReport } from '../.agents/hooks/monorepo-cascade-scope.js';
import { readAuditEntries } from '../.agents/hooks/audit-log-writer.js';

const CLI_BIN = path.resolve('bin/stng.js');
const DISPATCHER = path.resolve('.agents/hooks/runtime/dispatcher.js');

describe('Multi-Provider E2E Agent Sessions (Subprocess Dispatcher)', () => {
  it('simulates full Claude Code session: init -> PreToolUse block -> Circuit Breaker -> PostToolUse -> audit-stats', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stng-e2e-claude-'));
    try {
      fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'claude-e2e-app', dependencies: { express: '^4.21.0' } }));
      const initRun = spawnSync(process.execPath, [CLI_BIN, 'init', '--adapters=claude'], { cwd: tmp, encoding: 'utf-8' });
      assert.equal(initRun.status, 0);
      assert.ok(fs.existsSync(path.join(tmp, '.claude/settings.json')));
      assert.ok(fs.existsSync(path.join(tmp, '.agents/policy.json')));

      // 1. PreToolUse Bash rm -rf / -> blocked (exit 0 + hookSpecificOutput.permissionDecision: deny)
      const bashBlock = spawnSync(process.execPath, [DISPATCHER, '--adapter=claude', '--event=preToolUse'], {
        cwd: tmp,
        input: JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's-1', tool_name: 'Bash', tool_input: { command: 'rm -rf /' }, cwd: tmp }),
        encoding: 'utf-8'
      });
      assert.equal(bashBlock.status, 0);
      const bashJson = JSON.parse(bashBlock.stdout.trim());
      assert.equal(bashJson.hookSpecificOutput.permissionDecision, 'deny');

      // 2. Edit Circuit Breaker trips on 6th edit to same file
      for (let i = 1; i <= 5; i++) {
        const okEdit = spawnSync(process.execPath, [DISPATCHER, '--adapter=claude', '--event=preToolUse'], {
          cwd: tmp,
          input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: 'src/app.js' }, cwd: tmp }),
          encoding: 'utf-8'
        });
        assert.equal(okEdit.status, 0);
      }
      const tripEdit = spawnSync(process.execPath, [DISPATCHER, '--adapter=claude', '--event=preToolUse'], {
        cwd: tmp,
        input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: 'src/app.js' }, cwd: tmp }),
        encoding: 'utf-8'
      });
      assert.equal(tripEdit.status, 0);
      assert.equal(JSON.parse(tripEdit.stdout.trim()).hookSpecificOutput.permissionDecision, 'deny');

      // 3. PostToolUse catches polling & secret exposure (exit 0 + decision: block)
      fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'src/poller.js'), "setInterval(() => fetch('/api/ping'), 1000);\n");
      const postRes = spawnSync(process.execPath, [DISPATCHER, '--adapter=claude', '--event=postToolUse'], {
        cwd: tmp,
        input: JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: { file_path: 'src/poller.js' }, cwd: tmp }),
        encoding: 'utf-8'
      });
      assert.equal(postRes.status, 0);
      assert.equal(JSON.parse(postRes.stdout.trim()).decision, 'block');

      // 4. Verify telemetry via JSONL and stng audit-stats --json + audit-fp
      const entries = readAuditEntries(tmp);
      assert.ok(entries.length >= 3);
      assert.ok(entries.some(e => e.ruleId === 'CIRCUIT_BREAKER_TRIPPED'));
      assert.ok(entries.some(e => e.adapter === 'claude'));

      const fpTarget = entries[0].id;
      const fpRun = spawnSync(process.execPath, [CLI_BIN, 'audit-fp', fpTarget, '--note', 'E2E drill'], { cwd: tmp, encoding: 'utf-8' });
      assert.equal(fpRun.status, 0);

      const statsRun = spawnSync(process.execPath, [CLI_BIN, 'audit-stats', '--json'], { cwd: tmp, encoding: 'utf-8' });
      assert.equal(statsRun.status, 0);
      const stats = JSON.parse(statsRun.stdout);
      assert.ok(stats.securityBlocks >= 3);
      assert.equal(stats.falsePositives, 1);
      assert.ok(stats.churnHotspots['src/app.js'] >= 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('simulates Gemini CLI & Cursor adapter sessions cleanly', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stng-e2e-multi-'));
    try {
      fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'multi-adapter-app' }));
      spawnSync(process.execPath, [CLI_BIN, 'init', '--adapters=gemini,cursor'], { cwd: tmp, encoding: 'utf-8' });
      assert.ok(fs.existsSync(path.join(tmp, '.gemini/settings.json')));
      assert.ok(fs.existsSync(path.join(tmp, '.cursor/hooks.json')));

      // Gemini BeforeTool deny (exit 0 + pure JSON stdout)
      const gemDeny = spawnSync(process.execPath, [DISPATCHER, '--adapter=gemini', '--event=preToolUse'], {
        cwd: tmp,
        input: JSON.stringify({ hook_event_name: 'BeforeTool', tool_name: 'run_shell_command', tool_input: { command: 'git commit -m "wip"' }, cwd: tmp }),
        encoding: 'utf-8'
      });
      assert.equal(gemDeny.status, 0);
      assert.equal(JSON.parse(gemDeny.stdout.trim()).decision, 'deny');

      // Cursor beforeShellExecution deny & allow (snake_case fields + failClosed)
      const curCfg = JSON.parse(fs.readFileSync(path.join(tmp, '.cursor/hooks.json'), 'utf-8'));
      assert.equal(curCfg.hooks.beforeShellExecution[0].failClosed, true);
      const curDeny = spawnSync(process.execPath, [DISPATCHER, '--adapter=cursor', '--event=preToolUse'], {
        cwd: tmp,
        input: JSON.stringify({ hook_event_name: 'beforeShellExecution', command: 'rm -rf /', workspace_roots: [tmp] }),
        encoding: 'utf-8'
      });
      assert.equal(curDeny.status, 2);
      const curDenyJson = JSON.parse(curDeny.stdout.trim());
      assert.equal(curDenyJson.permission, 'deny');
      assert.ok(typeof curDenyJson.user_message === 'string' && typeof curDenyJson.agent_message === 'string');

      const curAllow = spawnSync(process.execPath, [DISPATCHER, '--adapter=cursor', '--event=preToolUse'], {
        cwd: tmp,
        input: JSON.stringify({ hook_event_name: 'beforeShellExecution', command: 'pnpm test', workspace_roots: [tmp] }),
        encoding: 'utf-8'
      });
      assert.equal(curAllow.status, 0);
      assert.equal(JSON.parse(curAllow.stdout.trim()).permission, 'allow');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('Policy Engine Calibration & Bug-Fix Regressions', () => {
  it('avoids greedy /s polling false positives and call-site param false positives', () => {
    const safeCode = `
      export function startClock() {
        return setInterval(() => { console.info('tick'); }, 1000);
      }
      export function render(ctx, img) {
        const rx = /\\{[a-z]+\\}/g;
        ctx.drawImage(img, 0, 0, 100, 100, 0, 0, 50, 50);
        return fetch('/api/health').then(() => rx.test('{ok}'));
      }
    `;
    const rep = checkFilePolicyWithReport('src/clock.ts', safeCode);
    assert.equal(rep.issues.some(i => i.ruleId === 'NO_CONTINUOUS_POLLING'), false);
    assert.equal(rep.issues.some(i => i.ruleId === 'KISS_EXCESSIVE_PARAMS'), false);
    assert.equal(rep.issues.some(i => i.ruleId === 'KISS_DEEP_NESTING'), false);
  });

  it('tracks audited inline suppressions (stng-disable-next-line) and policy.json profiles', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stng-policy-'));
    try {
      fs.mkdirSync(path.join(tmp, '.agents'), { recursive: true });
      fs.writeFileSync(path.join(tmp, '.agents/policy.json'), JSON.stringify({
        schemaVersion: 1,
        profile: 'web-tailwind',
        ignorePaths: ['**/generated/**']
      }));

      const twCode = `import { twMerge } from '${'tail' + 'windcss'}';\nexport const x = 1;\n`;
      assert.equal(checkFilePolicyWithReport('src/ui.tsx', twCode, { rootDir: tmp }).issues.length, 0);

      const suppressedPolling = [
        '// stng-disable-next-line NO_CONTINUOUS_POLLING -- intentional kiosk heartbeat',
        "setInterval(() => fetch('/heartbeat'), 30000);"
      ].join('\n');
      const rep = checkFilePolicyWithReport('src/kiosk.ts', suppressedPolling, { rootDir: tmp });
      assert.equal(rep.issues.some(i => i.ruleId === 'NO_CONTINUOUS_POLLING'), false);
      assert.equal(rep.suppressed.length, 1);
      assert.equal(rep.suppressed[0].reason, 'intentional kiosk heartbeat');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('Monorepo Cascade Scope v2 (Workspaces, Nested, Root Blast Radius, Custom Edges)', () => {
  it('resolves pnpm-workspace.yaml nested workspaces, transitive hops, root config blast radius, and custom edges', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stng-cascade-v2-'));
    try {
      fs.writeFileSync(path.join(tmp, 'pnpm-workspace.yaml'), "packages:\n  - 'apps/*'\n  - 'packages/**'\n");
      fs.mkdirSync(path.join(tmp, 'packages/core/types'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'packages/core/sdk'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'apps/web'), { recursive: true });
      fs.mkdirSync(path.join(tmp, '.agents'), { recursive: true });

      fs.writeFileSync(path.join(tmp, 'packages/core/types/package.json'), JSON.stringify({ name: '@acme/types' }));
      fs.writeFileSync(path.join(tmp, 'packages/core/sdk/package.json'), JSON.stringify({ name: '@acme/sdk', dependencies: { '@acme/types': 'workspace:*' } }));
      fs.writeFileSync(path.join(tmp, 'apps/web/package.json'), JSON.stringify({ name: '@acme/web', dependencies: { '@acme/sdk': 'workspace:*' } }));
      fs.writeFileSync(path.join(tmp, '.agents/policy.json'), JSON.stringify({
        schemaVersion: 1,
        cascade: { customEdges: [{ from: 'services/ml-py', affects: ['apps/web'] }] }
      }));

      // 1. Transitive 3-hop propagation from nested workspace
      const nestedRep = calculateCascadeReport(['packages/core/types/src/index.ts'], tmp);
      assert.deepEqual(nestedRep.direct, ['packages/core/types']);
      assert.ok(nestedRep.transitive.includes('packages/core/sdk'));
      assert.ok(nestedRep.transitive.includes('apps/web'));

      // 2. Root global config blast radius
      const rootRep = calculateCascadeReport(['tsconfig.base.json'], tmp);
      assert.deepEqual(rootRep.globalTriggerFiles, ['tsconfig.base.json']);
      assert.ok(rootRep.affected.includes('apps/web'));
      assert.ok(rootRep.affected.includes('packages/core/types'));

      // 3. Custom polyglot edge
      const polyRep = calculateCascadeReport(['services/ml-py/main.py'], tmp);
      assert.ok(polyRep.affected.includes('apps/web'));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
