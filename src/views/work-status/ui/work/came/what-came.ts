import type { Report, ReportAsked, Section, TaskEnd, WhatCame } from '@/shared/contract/task-asks';
import type { RowGlyph } from '@/widgets/work-monitor';

import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { rowChecksOf, type RowChecks } from './checks-seen';


/** How the block's head names the end. `atMs` is `null` where the kept time is that of the beginning. */
export type CameHead = EndedHead | { is: 'worked-on'; atMs: number };

/** How a turn ended, whatever came after it. */
export type EndedHead = { is: 'finished' | 'stopped' | 'failed' | 'left'; atMs: number } | { is: 'not-heard'; atMs: null };

export type CameLine = 'went-on' | 'cut' | 'stopped-early' | 'not-finished' | 'not-heard' | 'words-not-heard' | 'may-still-run';

export type SectionName = 'leftOut' | 'notChecked' | 'decided' | 'did';

const STOPPED = { 'by-the-person': 'stopped', failed: 'failed', 'agent-left': 'left' } as const;

export function headOf({ how, at, since }: Pick<WhatCame, 'how' | 'at' | 'since'>): CameHead {
  return how.kind === 'at-rest' && since === 'went-on' ? { is: 'worked-on', atMs: Date.parse(at) } : endedHeadOf({ how, at });
}

function endedHeadOf({ how, at }: Pick<WhatCame, 'how' | 'at'>): EndedHead {
  const atMs = Date.parse(at);
  if (how.kind === 'at-rest') return { is: 'finished', atMs };
  return how.why === 'not-heard' ? { is: 'not-heard', atMs: null } : { is: STOPPED[how.why], atMs };
}

/** How the newest turn ended behind a report that still stands; `null` while it runs or where nothing told. */
export const laterEndOf = ({ since, lastEnded }: Pick<WhatCame, 'since' | 'lastEnded'>): EndedHead | null => (since === 'went-on' && lastEnded ? endedHeadOf(lastEnded) : null);

/** What qualifies the end, one line each. That a report is missing says something only where one was asked for. */
export function qualifiersOf({ how, told, since }: Pick<WhatCame, 'how' | 'told' | 'since'>, asked: ReportAsked): CameLine[] {
  const hasReport = told.kind === 'report';
  const lacksReport = !hasReport && asked === 'yes';
  const lines: (CameLine | false)[] = [
    since === 'went-on' && (hasReport || lacksReport) && 'went-on',
    hasReport && told.report.whole === 'no' && 'cut',
    how.kind === 'before-its-end' && how.why === 'not-heard' && 'not-heard',
    since === 'nothing' && lacksReport && missingOf(how, told),
    how.kind === 'at-rest' && how.stillRuns === 'maybe' && 'may-still-run',
  ];
  return lines.filter((line) => line !== false);
}

function missingOf(how: WhatCame['how'], told: WhatCame['told']): CameLine | false {
  if (how.kind === 'at-rest') return told.kind === 'nothing' && 'words-not-heard';
  if (how.why === 'not-heard') return false;
  return how.why === 'by-the-person' ? 'stopped-early' : 'not-finished';
}

/** The first three always stand, what was left out before what was done; Did leaves where the agent did not say it. */
export function sectionsOf(report: Report): { name: SectionName; section: Section }[] {
  const first = (['leftOut', 'notChecked', 'decided'] as const).map((name) => ({ name, section: report[name] }));
  return report.did.kind === 'not-said' ? first : [...first, { name: 'did', section: report.did }];
}

/** How many stand under a heading; `null` where the report was cut, since the kept number is not the real one. */
export const countOf = (section: Section, { whole }: Pick<Report, 'whole'>): number | null => (section.kind === 'told' && whole === 'yes' ? section.lines.length : null);

/** The person stopped it themselves, so that is no news; and behind an agent that went on, what it does now comes first. */
export const isUnread = ({ settled, since, how }: WhatCame): boolean => settled === 'not' && since === 'nothing' && !(how.kind === 'before-its-end' && how.why === 'by-the-person');

/** `count`: `null` in a report that was cut. */
export type RowSection = { is: 'told'; count: number | null } | { is: 'none' } | { is: 'not-said' };

/** It ended as it should and names nothing that is missing, so what is left to do says more. */
export const isCalm = (says: RowSays | null): boolean =>
  says === null || says.is === 'finished-at' || (says.is === 'report' && says.leftOut.is === 'none' && says.notChecked.is === 'none');

export type RowSays =
  /** `report`: what the agent says is missing, where it says something. */
  | { is: 'checks'; checks: RowChecks; report: Extract<RowSays, { is: 'report' }> | null }
  | { is: 'report'; leftOut: RowSection; notChecked: RowSection }
  | { is: 'failed' | 'left' | 'not-heard' }
  | { is: 'failed-at' | 'stopped-at' | 'finished-at'; atMs: number };

/** Beside the report itself, only what it does not say. */
export const withoutReport = (says: RowSays | null): RowSays | null => (says?.is === 'report' ? null : says?.is === 'checks' ? { ...says, report: null } : says);

/** What the end says in the task's row. `says: null` leaves the second line to what the row knows by itself, `glyph: null` its shape. */
export interface RowCame {
  isUnread: boolean;
  glyph: RowGlyph | null;
  says: RowSays | null;
  /** Beside the name, where the second line has no time. */
  ageOfMs: number | null;
}

const GLYPH_OF: Record<EndedHead['is'], RowGlyph> = { finished: 'done', stopped: 'stopped', failed: 'stopped', left: 'stopped', 'not-heard': 'idle' };

/** `isOver`: no agent runs in the task, so the row alone cannot tell when it finished. `null`: the end says nothing there. */
export function rowCameOf({ came, report: asked }: Pick<TaskEnd, 'came' | 'report'>, isOver: boolean): RowCame | null {
  if (came.since === 'went-on') return laterRowOf(laterEndOf(came), isOver);
  const head = endedHeadOf(came);
  const glyph = GLYPH_OF[head.is];
  if (head.is === 'stopped') return { isUnread: false, glyph, says: { is: 'stopped-at', atMs: head.atMs }, ageOfMs: null };
  // The row of an agent that is still there tells its end by itself, but not that this end was a failure.
  const tellsEnd = isOver || head.is === 'failed';
  if (!isUnread(came)) return { isUnread: false, glyph: tellsEnd ? glyph : null, says: tellsEnd ? readSays(head) : null, ageOfMs: null };
  const says = unreadSays(came, head, asked);
  return { isUnread: true, glyph, says, ageOfMs: says === null || 'atMs' in says ? null : head.atMs };
}

const TELLS_ITS_END: ReadonlySet<RowSays['is']> = new Set<RowSays['is']>(['failed', 'left', 'not-heard', 'failed-at', 'stopped-at']);

/** `came` with the checks that stand against it ahead: what Atlas saw weighs more than what the agent says. An end that went wrong comes first. */
export function withChecks(came: RowCame | null, { came: end, checks }: Pick<TaskEnd, 'came' | 'checks'>, changes: TaskChangesRead | null): RowCame | null {
  const says = came?.says ?? null;
  if (says !== null && TELLS_ITS_END.has(says.is)) return came;
  const seen = rowChecksOf(checks, changes, isUnread(end));
  if (seen === null) return came;
  const report = says?.is === 'report' && !isCalm(says) ? says : null;
  return { isUnread: came?.isUnread ?? false, glyph: came?.glyph ?? null, says: { is: 'checks', checks: seen, report }, ageOfMs: came?.ageOfMs ?? Date.parse((end.lastEnded ?? end).at) };
}

/** The report behind it was given, so the row says how the later turn ended and not that a report is missing. */
function laterRowOf(later: EndedHead | null, isOver: boolean): RowCame | null {
  // The row of an agent that is still there tells by itself when it finished, and whether that was seen.
  if (later === null || (later.is === 'finished' && !isOver)) return null;
  return { isUnread: false, glyph: GLYPH_OF[later.is], says: readSays(later), ageOfMs: later.is === 'left' ? later.atMs : null };
}

const AT_IN_ROW = { finished: 'finished-at', failed: 'failed-at', stopped: 'stopped-at' } as const;

const readSays = (head: EndedHead): RowSays => (head.is === 'left' || head.is === 'not-heard' ? { is: head.is } : { is: AT_IN_ROW[head.is], atMs: head.atMs });

function unreadSays({ told }: WhatCame, head: EndedHead, asked: ReportAsked): RowSays | null {
  if (told.kind === 'report') {
    const { report } = told;
    const inRow = (section: Section): RowSection => (section.kind === 'told' ? { is: 'told', count: countOf(section, report) } : { is: section.kind === 'said-none' ? 'none' : 'not-said' });
    return { is: 'report', leftOut: inRow(report.leftOut), notChecked: inRow(report.notChecked) };
  }
  if (head.is === 'not-heard' || head.is === 'left') return { is: head.is };
  if (head.is === 'failed') return asked === 'yes' ? { is: 'failed' } : { is: 'failed-at', atMs: head.atMs };
  return asked === 'yes' ? { is: 'finished-at', atMs: head.atMs } : null;
}
