// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Wanted } from '@/shared/contract/task-asks';
import { standinTalk } from '@/tests/helpers/standin-talk';
import { waitFor } from '@/tests/helpers/wait-for';

vi.mock('use-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }));

import { useTalkSession } from '@/features/acp-session';
import type { UseAcpSessionOptions } from '@/features/acp-session/model/use-acp-session';
import { writesOutsideTheWiki } from '@/views/library/lib/turns/wiki-write';
import { deliverableWriteScope } from '@/views/organization/lib/deliverables/deliverable-write-scope';
import { organizationTurnScope } from '@/widgets/acp-chat-panel';

/** Each screen's place, with its real function, over the talk: a card says that a write lies outside it, and only the person answers. */

const ROOT = '/work/lamps';
const PAGE = 'wiki/lamps.md';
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

const inOrganization: Rule = { isOutsidePlace: (request) => organizationTurnScope(request, ROOT) !== null };
const inDeliverables: Rule = { isOutsidePlace: (request) => deliverableWriteScope(request, ROOT) !== null };
const inLibrary: Rule = { isOutsidePlace: (request) => writesOutsideTheWiki(request, ROOT) };

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('a screen’s own place over the talk', () => {
  it.each<[string, Rule, string, true | undefined]>([
    ['an organization turn writes a document of it', inOrganization, 'organization/people/a.md', undefined],
    ['an organization turn writes a note', inOrganization, 'notes/a.md', true],
    ['a deliverable has the name the screen gives it', inDeliverables, 'deliverables/2026-12-26-weekly.md', undefined],
    ['a deliverable turn writes a note', inDeliverables, 'notes/a.md', true],
    ['the Library writes a page', inLibrary, PAGE, undefined],
    ['the Library writes over a source', inLibrary, 'sources/a.md', true],
    ['the Library writes outside the folder', inLibrary, '/work/other/a.md', undefined],
    ['a screen has no place of its own', {}, 'notes/a.md', undefined],
  ])('leaves it to the person where %s, and says where it lies', async (_, options, file, isOutside) => {
    const { talk, now } = await working(options);
    await act(async () => talk.ask('a1', write(file)));
    await waitFor(() => expect(now().pending).not.toBeNull());
    expect(now().pending!.isOutsidePlace).toBe(isOutside);
    expect(talk.did.answers).toEqual([]);
    await act(async () => now().pending!.resolve(null));
    await waitFor(() => expect(talk.answersTo('a1')).toEqual(['refuse']));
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
