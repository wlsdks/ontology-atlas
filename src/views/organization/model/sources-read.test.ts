import { describe, expect, it } from 'vitest';

import type { TalkEvent } from '@/features/agent-talk';

import { sourcesReadInTurn } from './sources-read';

const ROOT = '/Users/me/acme';
const SENT = ['sources/a.md', 'sources/b.md', 'sources/c.md'];

const read = (rawInput: unknown, status = 'completed', toolKind = 'read'): TalkEvent => ({ kind: 'tool', id: String(Math.random()), title: 'Read', toolKind, status, rawInput });

const EVENTS: TalkEvent[] = [
  read({ file_path: `${ROOT}/sources/a.md` }),
  read({ server: 'files', tool: 'read_file', arguments: { path: 'sources/c.md' } }),
  read({ file_path: `${ROOT}/sources/b.md` }, 'failed'),
  read({ file_path: `${ROOT}/sources/b.md` }, 'completed', 'edit'),
];

describe('sourcesReadInTurn', () => {
  it('logs only the sent sources a completed read names when the turn completed: two of three', () => {
    expect(sourcesReadInTurn({ outcome: 'completed', events: EVENTS }, SENT, ROOT)).toEqual(['sources/a.md', 'sources/c.md']);
  });

  it.each(['cancelled', 'failed'] as const)('logs nothing for a %s turn, whatever it read', (outcome) => {
    expect(sourcesReadInTurn({ outcome, events: EVENTS }, SENT, ROOT)).toEqual([]);
  });

  it('logs nothing where a write was refused and the file was not written after all', () => {
    const write = (status: string) => read({ file_path: `${ROOT}/organization/roles/lead.md` }, status, 'edit');
    const first = read({ file_path: `${ROOT}/sources/a.md` });
    expect(sourcesReadInTurn({ outcome: 'completed', events: [first, write('failed')] }, SENT, ROOT)).toEqual([]);
    expect(sourcesReadInTurn({ outcome: 'completed', events: [first, write('failed'), write('completed')] }, SENT, ROOT)).toEqual(['sources/a.md']);
  });

  it('never logs a file outside the folder or one that was not sent', () => {
    const events = [read({ file_path: '/elsewhere/sources/a.md' }), read({ file_path: `${ROOT}/sources/d.md` }), read({ file_path: `${ROOT}/sources/../sources/b.md` })];
    expect(sourcesReadInTurn({ outcome: 'completed', events }, SENT, ROOT)).toEqual([]);
  });
});
