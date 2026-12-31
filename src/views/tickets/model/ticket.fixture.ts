import type { LinesChanged, OpenedTicket, PlaceOf, TicketFile, TicketPlace, TicketRow } from '@/shared/contract/tickets';

export const rowOf = (number: string, patch: Partial<TicketRow> = {}): TicketRow => ({
  number,
  title: `Work of ${number}`,
  state: 'working',
  agentNow: 'works',
  report: { kind: 'not-given' },
  agent: 'claude-code',
  task: null,
  branch: `feat/${number.toLowerCase()}`,
  writtenAt: '2026-12-28T05:00:00.000Z',
  beganAt: '2026-12-28T05:00:00.000Z',
  lastWordAt: '2026-12-28T05:00:00.000Z',
  waitingSinceAt: null,
  landedAt: null,
  places: [],
  outside: 0,
  sharesWith: [],
  ...patch,
});

export const conceptPlace = (concept: string): TicketPlace => ({ kind: 'concept', concept });
export const outsideAt = (concept: string): PlaceOf => ({ kind: 'concept', concept, note: concept });
export const fileAt = (path: string, lines: LinesChanged | null = { added: 1, removed: 0 }): TicketFile => ({ path, lines, isCommitted: true, changedAt: null });

export const openedOf = (patch: Partial<OpenedTicket> = {}): OpenedTicket => ({
  row: rowOf('T-466'),
  writtenBy: 'agent',
  asked: 'Make the menu small.',
  askedIs: 'their-words',
  folder: '/w',
  sessionPlace: null,
  mayChange: [],
  widened: [],
  wentOn: [],
  mustNot: [],
  doneWhen: [],
  found: [],
  did: [],
  decided: [], from: [], settles: null, isLineAwaited: false,
  left: [],
  commits: { base: null, newest: null, newestAt: null, landed: null, made: [] },
  changes: { kind: 'read', total: 0, outside: 0, places: [] },
  map: 'read',
  markdown: '',
  path: '/t/T-466.md',
  ...patch,
});
