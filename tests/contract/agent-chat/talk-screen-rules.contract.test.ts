// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { HostedVerdict } from '@/shared/contract/acp';
import type { Wanted } from '@/shared/contract/task-asks';
import { standinTalk } from '@/tests/helpers/standin-talk';
import { waitFor } from '@/tests/helpers/wait-for';

const rule = vi.hoisted(() => ({ verdict: { kind: 'applies', target: 'a.md', removes: null } as unknown }));
const document = vi.hoisted(() => ({ judge: vi.fn() }));
vi.mock('@/shared/lib/agent-undo', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/lib/agent-undo')>(),
  isUndoReady: () => true, isAgentUndoAvailable: () => true, isTrackedByUndo: async () => true,
  beginUndoTurn: async () => ({ ready: true, turnId: 'undo-1' }), setAsideOthersChanges: async () => {},
  endUndoTurn: async () => {}, noteUndoToolStarted: () => {}, noteUndoToolSettled: () => {}, closeUndoGroup: async () => {},
}));
vi.mock('@tauri-apps/api/core', async (importOriginal) => {
  const { invokeOf } = await import('@/tests/helpers/fake-operations');
  return { ...await importOriginal<typeof import('@tauri-apps/api/core')>(), invoke: invokeOf({ agent_request_verdict: () => rule.verdict as HostedVerdict }) };
});
vi.mock('@/features/acp-session/model/permissions/native-organization-judge', () => ({ NATIVE_ORGANIZATION_JUDGE: { text: async () => null, judge: document.judge } }));
vi.mock('use-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }));

import { useTalkSession } from '@/features/acp-session';
import type { UseAcpSessionOptions } from '@/features/acp-session/model/use-acp-session';
import { libraryAutoDecision } from '@/views/library/lib/turns/library-auto-decision';
import type { LiveLibraryFolder } from '@/views/library/lib/turns/library-folder-mirror';
import { deliverableWriteScope } from '@/views/organization/lib/deliverables/deliverable-write-scope';
import { organizationTurnScope } from '@/widgets/acp-chat-panel';

/** Each screen's own rule, with its real function, over the talk: a write it does not let through is never allowed. */

const ROOT = '/work/lamps';
const PAGE = 'wiki/lamps.md';
const APPLIES: HostedVerdict = { kind: 'applies', target: 'a.md', removes: null };
const write = (file: string): Wanted => ({ kind: 'write', file, text: 'one', others: [] });
type Rule = Partial<UseAcpSessionOptions>;

async function working(options: Rule) {
  const talk = standinTalk();
  const props = { runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: ROOT, undoableTurns: true, rememberChoices: true, ...options } as UseAcpSessionOptions;
  const hook = renderHook(() => useTalkSession(props, talk.wire));
  await act(async () => hook.result.current.start());
  await act(async () => void hook.result.current.send('Write it down'));
  await waitFor(() => expect(hook.result.current.talk.terminal).toBe('terminal-1'));
  await act(async () => talk.begin('Write it down', 'at-the-start'));
  return { talk, now: () => hook.result.current };
}

const inOrganization: Rule = { autoDecide: (request) => organizationTurnScope(request, ROOT) };
const inDeliverables: Rule = { autoDecide: (request) => deliverableWriteScope(request, ROOT) };
const inLibrary = (writeMode: LiveLibraryFolder['writeMode'], ok: boolean, vaultRoot = ROOT): Rule => ({
  autoDecide: (request) => libraryAutoDecision(request, ROOT, () => ({ vaultRoot, docs: [], sources: [], writeMode }), async () => ({ path: PAGE, ok, problems: [], text: 'one', before: null })),
});
const onlyAnswers: Rule = { turnReadOnly: () => true };

beforeEach(() => {
  rule.verdict = APPLIES;
  document.judge.mockReset().mockResolvedValue({ refused: [] });
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('a screen’s own rule over the talk', () => {
  it.each<[string, Rule, string]>([
    ['an organization turn writes a note', inOrganization, 'notes/a.md'],
    ['a deliverable turn writes a note', inDeliverables, 'notes/a.md'],
    ['a deliverable turn writes a name the screen would not give', inDeliverables, 'deliverables/notes.md'],
  ])('refuses at once where %s', async (_, options, file) => {
    const { talk, now } = await working(options);
    await act(async () => talk.ask('a1', write(file)));
    await waitFor(() => expect(talk.answersTo('a1')).toEqual([{ kind: 'refuse', by: 'screen-rule' }]));
    expect(now().pending).toBeNull();
  });

  it('refuses a document of the organization that does not fit, before any screen’s rule', async () => {
    document.judge.mockResolvedValue({ refused: [{ code: 'mine-changed', detail: '' }] });
    const { talk } = await working({ autoDecide: () => 'organization/people/a.md' });
    await act(async () => talk.ask('a1', write('organization/people/a.md')));
    await waitFor(() => expect(document.judge).toHaveBeenCalled());
    await waitFor(() => expect(talk.answersTo('a1').map(({ kind }) => kind)).toEqual(['refuse']));
  });

  it.each<[string, Rule, string, HostedVerdict]>([
    ['the Library asks before each page', inLibrary('ask', true), PAGE, APPLIES],
    ['a page does not fit the wiki contract', inLibrary('auto', false), PAGE, APPLIES],
    ['the Library has another folder open by now', inLibrary('auto', true, '/work/other'), PAGE, APPLIES],
    ['the turn only answers', onlyAnswers, 'notes/a.md', APPLIES],
    ['a fix writes outside its worktree', { fixId: 'fix-1' }, '/work/lamps/src/a.ts', { kind: 'asks' }],
  ])('leaves it to the person where %s, whose refusal goes back', async (_, options, file, verdict) => {
    rule.verdict = verdict;
    const { talk, now } = await working(options);
    await act(async () => talk.ask('a1', write(file)));
    await waitFor(() => expect(now().pending).not.toBeNull());
    expect(talk.did.answers).toEqual([]);
    await act(async () => now().pending!.resolve(null));
    await waitFor(() => expect(talk.answersTo('a1')).toEqual([{ kind: 'refuse', by: 'person' }]));
  });

  it.each<[string, Rule, string, HostedVerdict]>([
    ['a deliverable has the name the screen gives it', inDeliverables, 'deliverables/2026-12-26-weekly.md', APPLIES],
    ['a page fits while the Library applies them', inLibrary('auto', true), PAGE, APPLIES],
    ['a fix writes in its worktree', { fixId: 'fix-1' }, '/work/fixes/fix-1/a.ts', { kind: 'edits-fix', target: 'a.ts' }],
  ])('lets the write through where %s', async (_, options, file, verdict) => {
    rule.verdict = verdict;
    const { talk } = await working(options);
    await act(async () => talk.ask('a1', write(file)));
    await waitFor(() => expect(talk.answersTo('a1').map(({ kind }) => kind)).toEqual(['allow-once']));
  });

  it('sends no investigation whose concept is another one by now', async () => {
    const talk = standinTalk();
    const hook = renderHook(() => useTalkSession({ runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: ROOT } as UseAcpSessionOptions, talk.wire));
    await act(async () => hook.result.current.start());
    const isSent = await act(async () => hook.result.current.sendInvestigation('Why?', { runtimeId: 'claude-acp', revalidate: async () => false }));
    expect(isSent).toBe(false);
    expect(talk.did.opened).toEqual([]);
  });
});
