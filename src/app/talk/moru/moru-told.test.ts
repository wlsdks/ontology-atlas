import { describe, expect, it } from 'vitest';

import { noteEndedEarly } from '@/features/acp-session/model/turns/ended-early';
import type { AcpSessionTold } from '@/widgets/acp-chat-panel';
import { afterTold, NOTHING_TOLD } from './moru-told';

const FOLDER = '/work';
const asked = { kind: 'user', id: '1', text: 'Look at refunds' } as const;
const tool = (status: string) => ({ kind: 'tool', id: '2', title: 'Read', toolKind: 'read', status }) as const;
const session = (status: AcpSessionTold['status'], events: AcpSessionTold['events'] = [asked], error: string | null = null): AcpSessionTold => ({ status, events, pending: null, sessionId: 's', error });

describe('what the talk told', () => {
  const started = afterTold(NOTHING_TOLD, FOLDER, session('thinking'), 1000);

  it('keeps when the turn began and when its newest step came', () => {
    const stepped = afterTold(started, FOLDER, session('thinking', [asked, tool('in_progress')]), 5000);
    expect(stepped.running).toEqual({ startedAt: 1000, newestStepAt: 5000 });
    expect(stepped.stepKey).not.toBe(started.stepKey);
    expect(afterTold(stepped, FOLDER, session('thinking', [asked, tool('in_progress')]), 90_000)).toBe(stepped);
  });

  it('leaves an unread end, answered or failed, and only after a turn it saw', () => {
    expect(afterTold(started, FOLDER, session('ready'), 9000)).toMatchObject({ running: null, ended: { turnId: '1', stop: null } });
    expect(afterTold(NOTHING_TOLD, FOLDER, session('ready'), 9000).ended).toBeNull();
  });

  it.each([
    ['exited', null, 'exited'],
    ['error', 'usage limit reached', 'limit'],
    ['error', 'getaddrinfo ENOTFOUND', 'network'],
    ['error', 'authentication_failed', 'signIn'],
    ['error', 'something odd', 'other'],
    ['error', null, 'notWhole'],
  ] as const)('keeps why a turn stopped: %s, %s', (status, error, stop) => {
    expect(afterTold(started, FOLDER, session(status, [asked], error), 9000).ended?.stop).toBe(stop);
  });

  it('says only that the answer is not whole when nothing tells why, as at a limit of tokens', () => {
    for (const how of ['failed', 'cut-off'] as const) {
      noteEndedEarly(how, [asked], asked.id, how);
      expect(afterTold(started, FOLDER, { ...session('ready'), sessionId: how }, 9000).ended?.stop).toBe('notWhole');
    }
  });

  it('tells a stop the person made from one a refusal brought', () => {
    for (const how of ['stopped', 'refused'] as const) {
      noteEndedEarly(how, [asked], asked.id, how);
      expect(afterTold(started, FOLDER, { ...session('ready'), sessionId: how }, 9000).ended?.stop).toBe(how);
    }
  });

  it('says nothing of an end it did not see, and nothing of another folder', () => {
    expect(afterTold(started, FOLDER, null, 9000)).toMatchObject({ running: null, ended: null });
    expect(afterTold(started, '/other', session('ready'), 9000)).toMatchObject({ folder: '/other', running: null, ended: null });
  });
});
