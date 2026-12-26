import { describe, expect, it } from 'vitest';

import type { AcpSessionTold } from '@/widgets/acp-chat-panel';
import { afterTold, NOTHING_TOLD } from './moru-told';

const FOLDER = '/work';
const asked = { kind: 'user', id: '1', text: 'Look at refunds' } as const;
const tool = (status: string) => ({ kind: 'tool', id: '2', title: 'Read', toolKind: 'read', status }) as const;
const session = (status: AcpSessionTold['status'], events: AcpSessionTold['events'] = [asked]): AcpSessionTold => ({ status, events, pending: null, sessionId: 's' });

describe('what the talk told', () => {
  const started = afterTold(NOTHING_TOLD, FOLDER, session('thinking'), 1000);

  it('keeps when the turn began and when its newest step came', () => {
    const stepped = afterTold(started, FOLDER, session('thinking', [asked, tool('in_progress')]), 5000);
    expect(stepped.running).toEqual({ startedAt: 1000, newestStepAt: 5000 });
    expect(stepped.stepKey).not.toBe(started.stepKey);
    expect(afterTold(stepped, FOLDER, session('thinking', [asked, tool('in_progress')]), 90_000)).toBe(stepped);
  });

  it('leaves an unread end, answered or failed, and only after a turn it saw', () => {
    expect(afterTold(started, FOLDER, session('ready'), 9000)).toMatchObject({ running: null, ended: { failed: false } });
    expect(afterTold(started, FOLDER, session('exited'), 9000)).toMatchObject({ ended: { failed: true } });
    expect(afterTold(NOTHING_TOLD, FOLDER, session('ready'), 9000).ended).toBeNull();
  });

  it('says nothing of an end it did not see, and nothing of another folder', () => {
    expect(afterTold(started, FOLDER, null, 9000)).toMatchObject({ running: null, ended: null });
    expect(afterTold(started, '/other', session('ready'), 9000)).toMatchObject({ folder: '/other', running: null, ended: null });
  });
});
