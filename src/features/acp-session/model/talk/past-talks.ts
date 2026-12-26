import { cutText } from '@/shared/lib/cut-text';
import { compareText } from '@/shared/lib/locale-text/text-order';

import type { AcpEvent } from '../conversation/acp-events';
import type { AcpSessionSummary } from '../session-summaries';
import type { TurnBook } from './whose-turn';

const TITLE_LETTERS = 80;

/** A conversation of this sitting. Its words stand only here; Claude Code keeps its own. */
export interface PastTalk {
  id: string;
  /** Its last opening, by which it goes on. */
  opened: string;
  lastTurn: string | null;
  folder: string;
  runtimeId: string;
  events: readonly AcpEvent[];
  /** The messages the talk has lines of, some of which stand in `events` by another id. */
  heard: TurnBook['heard'];
  updatedAt: string;
  standsApart: boolean;
  investigates: boolean;
}

function titleOf(events: readonly AcpEvent[]): string | null {
  const first = events.find((event) => event.kind === 'user');
  if (first?.kind !== 'user') return null;
  return cutText((first.shown ?? first.text).replace(/\s+/g, ' ').trim(), TITLE_LETTERS) || null;
}

/** The conversations of this sitting that can go on. One that is open somewhere is offered to nobody else. */
export function createPastTalks() {
  const talks = new Map<string, PastTalk>();
  const open = new Set<string>();
  const of = (folder: string, runtimeId: string) => [...talks.values()]
    .filter((talk) => talk.folder === folder && talk.runtimeId === runtimeId)
    .sort((a, b) => compareText(b.updatedAt, a.updatedAt));
  return {
    keep(talk: PastTalk) {
      if (talk.events.some((event) => event.kind === 'user')) talks.set(talk.id, talk);
    },
    take(id: string): PastTalk | null {
      const talk = open.has(id) ? null : talks.get(id) ?? null;
      if (talk) open.add(id);
      return talk;
    },
    hold: (id: string) => void open.add(id),
    leave: (id: string) => void open.delete(id),
    latest: (folder: string, runtimeId: string): string | null => of(folder, runtimeId).find((talk) => !talk.standsApart && !open.has(talk.id))?.id ?? null,
    listed: (folder: string, runtimeId: string): AcpSessionSummary[] => of(folder, runtimeId)
      .map((talk) => ({ sessionId: talk.id, cwd: talk.folder, title: titleOf(talk.events), updatedAt: talk.updatedAt })),
  };
}

export const pastTalks = createPastTalks();
