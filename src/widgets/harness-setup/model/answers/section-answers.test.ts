import { describe, expect, it } from 'vitest';

import { reportOf } from '../../../../../tests/helpers/agent-file-scan-program';

import { buildChecksPath } from '../checks-path/build-checks-path';
import { checksPathInput } from '../checks-path/checks-path-input';
import { buildHarnessSetup, type ToolFilter } from '../harness-setup';
import { checksAnswer, contextAnswer, guardrailsAnswer } from './section-answers';
import { setupFaults } from './setup-faults';

const settings = (value: object) => ({ '.claude/settings.json': JSON.stringify(value) });
const hook = (event: string, command: string) => ({ hooks: { [event]: [{ matcher: 'Bash', hooks: [{ type: 'command', command }] }] } });

const setupOf = async (files: Record<string, string>, filter: ToolFilter = null) => buildHarnessSetup(await reportOf(files), filter);

async function checksOf(files: Record<string, string>, missed = 0) {
  const report = await reportOf(files);
  return checksAnswer(buildHarnessSetup(report), buildChecksPath(checksPathInput(report, { editCount: 0, platform: 'MacIntel' })), missed);
}

const workflow = (run: string) => `on: pull_request\njobs:\n  test:\n    runs-on: macos-latest\n    steps:\n      - run: ${run}\n`;

describe('setupFaults', () => {
  it('puts a guard that is not there before a file Codex cuts off', async () => {
    const setup = await setupOf({ 'AGENTS.md': 'x'.repeat(33 * 1024), ...settings(hook('PreToolUse', '.claude/hooks/gone.sh')) });
    expect(setupFaults(setup).map(({ kind, tab }) => [kind, tab])).toEqual([['hook-missing', 'guardrails'], ['codex-cap', 'context']]);
  });

  it('files a missing check under Checks and a missing session hook under Context', async () => {
    const hooks = { ...hook('PostToolUse', '.claude/hooks/a.sh').hooks, ...hook('SessionStart', '.claude/hooks/b.sh').hooks };
    expect(setupFaults(await setupOf(settings({ hooks }))).map(({ tab }) => tab)).toEqual(['checks', 'context']);
  });

  it('tells a guard that lets everything through from one that refuses everything, the first being worse', async () => {
    const refusing = setupFaults(await setupOf(settings(hook('PreToolUse', 'python3 .claude/hooks/gone.py'))));
    expect(refusing).toMatchObject([{ tab: 'guardrails', refuses: true, hooks: [{ item: { withoutScript: 'refused' } }] }]);
    const entry = (command: string) => ({ matcher: 'Bash', hooks: [{ type: 'command', command }] });
    const both = setupFaults(await setupOf(settings({ hooks: { PreToolUse: [entry('python3 .claude/hooks/gone.py'), entry('.claude/hooks/gone.sh')] } })));
    expect(both).toMatchObject([{ refuses: false, hooks: [{ item: { withoutScript: 'goesOn' } }] }, { refuses: true }]);
  });

  it('announces no check for a hook that checks nothing', async () => {
    expect(setupFaults(await setupOf(settings(hook('Notification', '.claude/hooks/gone.sh'))))).toEqual([]);
  });

  it('names the file Codex cuts off: the nested one, unless the root fills the limit alone', async () => {
    const files = (root: number) => setupOf({ 'AGENTS.md': 'x'.repeat(root * 1024), 'web/AGENTS.md': 'x'.repeat(5 * 1024) });
    expect(setupFaults(await files(30))).toMatchObject([{ path: 'web/AGENTS.md', itemKey: 'file:web/AGENTS.md', files: ['AGENTS.md', 'web/AGENTS.md'] }]);
    expect(setupFaults(await files(40))).toMatchObject([{ path: 'AGENTS.md', itemKey: 'file:AGENTS.md' }]);
  });

  it('finds nothing in files that are whole', async () => {
    expect(setupFaults(await setupOf({ 'CLAUDE.md': '# Shop\n' }))).toEqual([]);
  });
});

describe('contextAnswer', () => {
  it('counts the files Claude Code starts with, and the rules it reads later', async () => {
    const setup = await setupOf({ 'CLAUDE.md': '# Shop\n', '.claude/rules/a.md': '# A\n', '.claude/rules/b.md': '---\npaths:\n  - "src/**"\n---\n# B\n' });
    expect(contextAnswer(setup)).toMatchObject({ title: { key: 'context.claude', values: { count: 2 } }, second: { key: 'context.byPath', values: { count: 1, total: 2 } } });
  });

  it('names the one file', async () => {
    expect(contextAnswer(await setupOf({ 'CLAUDE.md': '# Shop\n' })).second).toEqual({ file: 'CLAUDE.md' });
  });

  it('speaks for Codex under its filter, and says when it cannot read to the end', async () => {
    expect(contextAnswer(await setupOf({ 'AGENTS.md': '# Shop\n' }, 'codex')).title).toEqual({ key: 'context.codex' });
    expect(contextAnswer(await setupOf({ 'AGENTS.md': 'x'.repeat(33 * 1024) })).title).toEqual({ key: 'fault.cap.title', values: { file: 'AGENTS.md' } });
  });

  it('says there is nothing only where there is nothing', async () => {
    expect(contextAnswer(await setupOf({})).title).toEqual({ key: 'context.nothing' });
    expect(contextAnswer({ ...(await setupOf({})), leavesGuidesOut: true }).title).toEqual({ key: 'context.leftOut' });
    expect(contextAnswer(await setupOf({ '.mcp.json': '{"mcpServers":{}}' })).title).toEqual({ key: 'context.noneAtStart' });
  });
});

describe('guardrailsAnswer', () => {
  it('counts no hook whose script is empty', async () => {
    const guarded = (script: string) => setupOf({ ...settings(hook('PreToolUse', '.claude/hooks/guard.sh')), '.claude/hooks/guard.sh': script });
    expect(guardrailsAnswer(await guarded('exit 2\n'), null, null).title).toEqual({ key: 'guardrails.hooks', values: { hooks: 1 } });
    expect(guardrailsAnswer(await guarded(''), null, null).title).toEqual({ key: 'guardrails.nothing' });
  });

  const titleOf = async (files: Record<string, string>) => guardrailsAnswer(await setupOf(files), null, null).title;

  it('counts only what stops an action', async () => {
    const script = { '.claude/hooks/guard.sh': '#!/bin/sh\n' };
    const guard = hook('PreToolUse', '.claude/hooks/guard.sh');
    expect(await titleOf({ ...script, ...settings({ ...guard, permissions: { deny: ['Read(.env)'], allow: ['Bash'] } }) })).toEqual({ key: 'guardrails.both', values: { deny: 1, hooks: 1 } });
    expect(await titleOf({ ...script, ...settings(guard) })).toEqual({ key: 'guardrails.hooks', values: { hooks: 1 } });
    expect(await titleOf(settings({ permissions: { ask: ['Bash'] } }))).toEqual({ key: 'guardrails.ask', values: { ask: 1 } });
    expect(await titleOf({ 'CLAUDE.md': '# Shop\n' })).toEqual({ key: 'guardrails.nothing' });
  });

  it('leads with the guard that is not there', async () => {
    expect(await titleOf(settings({ ...hook('PreToolUse', '.claude/hooks/gone.sh'), permissions: { deny: ['Read(.env)'] } }))).toEqual({ key: 'fault.guardrails.title', values: { count: 1 } });
  });
});

describe('checksAnswer', () => {
  it('says which CI jobs nothing here runs first', async () => {
    expect(await checksOf({ '.github/workflows/ci.yml': workflow('npx vitest run') })).toMatchObject({ title: { key: 'checks.allOnlyCi', values: { jobs: 1 } }, second: { key: 'checks.noneLocal' } });
  });

  it('says when the same check runs before a push', async () => {
    const answer = await checksOf({ '.github/workflows/ci.yml': workflow('npx vitest run'), '.githooks/pre-push': '#!/bin/sh\nnpx vitest run\n' });
    expect(answer).toMatchObject({ title: { key: 'checks.allLocal', values: { jobs: 1 } }, second: null });
  });

  it('tells no CI from no checks at all', async () => {
    expect((await checksOf({ '.githooks/pre-push': '#!/bin/sh\nnpx vitest run\n' })).title).toEqual({ key: 'checks.noCi' });
    expect((await checksOf({ 'CLAUDE.md': '# Shop\n' })).title).toEqual({ key: 'checks.nothing' });
  });

  it('gives what the checks missed before what does not run here', async () => {
    expect((await checksOf({ '.github/workflows/ci.yml': workflow('npx vitest run') }, 3)).second).toEqual({ key: 'checks.missed', values: { count: 3 } });
  });
});
