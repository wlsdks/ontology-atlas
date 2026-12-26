import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { AcpChatPanelProps } from '@/widgets/acp-chat-panel';

import messages from '../../../../messages/ko.json';
import { TALK } from '../model/job-talk';
import { newCase, newWork, withOneOpen, type JobWork } from '../model/job-work';
import type { TeachFolder } from '../model/teach-folder';
import type { KeepRules } from '../model/use-keep-rules';
import { JobView } from './JobView';

const chat = vi.hoisted(() => ({ props: null as unknown, mounts: 0, stop: vi.fn() }));
vi.mock('@/widgets/acp-chat-panel', async () => {
  const { useEffect } = await import('react');
  return {
    stopConversationTurn: chat.stop,
    AcpChatPanel: (props: unknown) => {
      useEffect(() => { chat.mounts += 1; }, []);
      chat.props = props;
      return <div data-testid="chat" />;
    },
  };
});

const words = messages.teachAi.talk;
const panel = () => chat.props as AcpChatPanelProps & { keepKey: string };
let work: JobWork | null;

function show(over: Partial<JobWork> = {}, agentId: string | null = 'claude-acp') {
  work = withOneOpen({ ...newWork('a', 'Quotes', 'q.md'), cases: [newCase(1, 'case 1')], ...over });
  const folder = {
    rootPath: '/shop',
    work: () => work,
    update: (_: string, next: (now: JobWork) => JobWork) => {
      work = withOneOpen(next(work!));
      rerender(page());
    },
  } as unknown as TeachFolder;
  const page = () => (
    <IntlProvider locale="ko" messages={messages}>
      {work ? <JobView listSeat={null} folder={folder} work={work} who="" agent={{ state: 'ready', id: agentId, name: 'Claude', mcpServers: [] }} rules={{ keep: vi.fn(), undo: vi.fn(), writeAgain: vi.fn(), last: null } as unknown as KeepRules} /> : null}
    </IntlProvider>
  );
  const { rerender } = render(page());
  return { draw: () => rerender(page()) };
}
const row = () => screen.getByTestId('teach-talk');
const open = () => document.querySelectorAll('[data-testid=teach-list] [aria-current]');

beforeEach(() => {
  Object.assign(chat, { props: null, mounts: 0 });
  chat.stop.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

it('types the job by its name and the ban on guessing, sends nothing, and leaves one row open', () => {
  show();
  expect(row()).toHaveTextContent(words.press);
  expect(row()).toHaveTextContent(words.when);
  fireEvent.click(row());
  expect(panel().prefillRequest?.text).toBe(`${words.line.replace('{job}', 'Quotes')}\n`);
  expect(panel().openingRequest).toBeUndefined();
  expect(panel().resumeLatest).toBe(false);
  expect(panel().systemPromptAppendix).toContain(`"${messages.teachAi.rules.add}"`);
  expect(panel().systemPromptAppendix).toContain('`q.md`');
  expect(row()).toHaveTextContent(words.unsent);
  expect([...open()]).toEqual([row()]);
  expect(screen.queryByTestId('teach-letter')).toBeNull();
  expect(screen.getAllByTestId('teach-rules')).toHaveLength(1);
});

it('stays as it is behind a case, and is the same one on the way back', () => {
  show();
  fireEvent.click(row());
  fireEvent.click(document.querySelector('[data-case="1"]')!);
  expect(panel().putAway).toBe(true);
  expect(open()).toHaveLength(1);
  expect(screen.getAllByTestId('teach-rules')).toHaveLength(1);
  const { nonce } = panel().prefillRequest!;
  fireEvent.click(row());
  expect(panel()).toMatchObject({ putAway: false, prefillRequest: { nonce } });
  expect(chat.mounts).toBe(1);
});

it('says in its row what the agent does, and comes back to the same conversation when the page does', () => {
  show();
  fireEvent.click(row());
  const events = [{ kind: 'user' as const, id: 'u', text: 'x' }];
  act(() => panel().onSessionTold!({ status: 'thinking', events, pending: {} as never, error: null, sessionId: 's1' }));
  expect(row()).toHaveTextContent(words.asks);
  expect(panel().prefillRequest).toBeNull();
  const { talk } = work!;
  cleanup();
  chat.props = null;
  // Behind a case nothing is opened, so no agent starts.
  show({ talk, opened: 1 });
  expect(chat.props).toBeNull();
  cleanup();
  show({ talk, opened: TALK });
  expect(panel()).toMatchObject({ standsApart: true, job: 'q.md', resumeLatest: false, resumeFirst: { sessionId: 's1' } });
});

it('stops its turn with the job, and not when another job is opened over it', () => {
  show();
  fireEvent.click(row());
  cleanup();
  expect(chat.stop).not.toHaveBeenCalled();
  const again = show();
  fireEvent.click(row());
  work = null;
  again.draw();
  expect(chat.stop).toHaveBeenCalledWith('teach:/shop:a:claude-acp');
});

it('is offered only where Claude is ready and can find the file of the job', () => {
  show({ jobPath: null });
  expect(screen.queryByTestId('teach-talk')).toBeNull();
  cleanup();
  show({ file: 'gone' });
  expect(screen.queryByTestId('teach-talk')).toBeNull();
  cleanup();
  show({}, null);
  expect(screen.queryByTestId('teach-talk')).toBeNull();
});
