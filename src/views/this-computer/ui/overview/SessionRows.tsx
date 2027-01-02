import type { Ref } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { newestStepOf } from '@/shared/lib/work-status/signals/running-board';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import { Button } from '@/shared/ui';
import { type CheckRecord, isOnlyRunning, sessionColour, SessionTile, sumOf, useAgeWords, type Facts, type MonitorSession, type SessionFacts } from '@/widgets/work-monitor';

import { DEED_ROW, ENDED_ROW_AT_LEAST, type SessionGroups } from '../../model/glance';
import type { Deed } from '../../model/session-feed';
import type { Story } from '../../model/story';
import { LaneOf } from '../chart/LaneOf';
import { FeedLine } from '../frame/Feed';
import { useDeedWords } from '../frame/SessionFeed';
import { Box, QUIET, rowClass, Strip, type RowHeights } from '../frame/Box';
import { EMPHASIS, Figures, FOCUS, isWalkedTo, MemoryBar, Name, NameAndFact, Toggle } from './cells';

const HEIGHTS: Record<'full' | 'folded', RowHeights> = { full: { least: 40, most: 56 }, folded: { least: 48, most: 56 } };
const ENDED = { least: ENDED_ROW_AT_LEAST, most: 56 };
const WEIGHT = 5;
const STATE = cn('min-w-0 truncate [grid-area:fact]', QUIET);

export function useSince() {
  const words = useAgeWords();
  return (sinceMs: number, nowMs: number) => words(stepAgeOf(sinceMs, nowMs, 'active').text);
}

/** What holds first: it waits for a person, it failed, it checks or waits to, it is quiet, it works. */
function State({ of: { session: { key, agent }, quietSinceMs }, checks, nowMs }: { of: SessionFacts; checks: CheckRecord; nowMs: number }) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer');
  const since = useSince();
  if (agent.group === 'needsYou') return <span data-testid="computer-state" className={cn(STATE, 'text-[color:var(--color-status-warning)]')}>{t('timeline.wait')}</span>;
  if (agent.state === 'failed') return <span data-testid="computer-state" className={cn(STATE, 'text-[color:var(--color-danger-text-strong)]')}>{t('state.failed')}</span>;
  const running = checks.get(key)?.running ?? [];
  if (running.length > 0) {
    const isWaiting = running.every((check) => check.isWaiting);
    return <span data-testid="computer-state" className={cn(STATE, !isWaiting && 'text-[color:var(--color-text-primary)]')}>{own(isWaiting ? 'checks.waits' : 'checks.runs')}</span>;
  }
  if (quietSinceMs === null && (agent.group === 'finished' || agent.group === 'idle')) return <span data-testid="computer-state" className={STATE}>{t('group.idle')}</span>;
  return <span data-testid="computer-state" className={STATE}>{quietSinceMs === null ? t(isOnlyRunning(agent) && newestStepOf(agent) === null ? 'startWork.runs' : 'group.working') : own('quietFor', { age: since(quietSinceMs, nowMs) })}</span>;
}

export interface SessionBoxProps {
  groups: SessionGroups;
  checks: CheckRecord;
  /** `null` while nothing is read: the rows then have no figures. */
  facts: Facts | null;
  isFolded: boolean;
  /** What each did last, for the rows that have the room to say it. */
  deeds: ReadonlyMap<string, readonly Deed[]>;
  isStale: boolean;
  /** The memory of the heaviest row, where the rows have bars of it and no lanes. */
  mostGb: number | null;
  story: Story;
  laneWidth: number;
  nowMs: number;
  chosen: string | null;
  /** The sessions are those of now, and not of before the page was left. */
  canOpen: boolean;
  isQuietOpen: boolean;
  onQuiet: () => void;
  onOpen: (key: string | null) => void;
  onLight: (key: string | null) => void;
  onBlock: (session: string, atMs: number) => void;
  onWork: () => void;
  /** Whose parent is the box, for what must know where its rows stand. */
  firstRow: Ref<HTMLLIElement>;
}

/** The keyboard has one stop for all rows; the arrows walk along them. */
function walk(event: React.KeyboardEvent<HTMLElement>) {
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  if (step === 0) return;
  const rows = [...event.currentTarget.closest('ul')!.querySelectorAll<HTMLElement>('[data-session-row]')];
  event.preventDefault();
  rows[rows.indexOf(event.currentTarget) + step]?.focus();
}

export function SessionBox({ groups: { active, quiet }, checks, facts, isFolded, deeds, isStale, mostGb, story, laneWidth, nowMs, chosen, canOpen, isQuietOpen, onQuiet, onOpen, onLight, onBlock, onWork, firstRow }: SessionBoxProps) {
  const own = useTranslations('thisComputer');
  const since = useSince();
  const eventOf = useDeedWords(nowMs);
  const heights = HEIGHTS[isFolded ? 'folded' : 'full'];
  const shown = [...active, ...(isQuietOpen ? quiet : [])];
  const count = active.length + (quiet.length > 0 ? 1 : 0) + (isQuietOpen ? quiet.length : 0);
  if (count === 0) {
    return (
      <Box tone="raised" rows={1} weight={WEIGHT} heights={heights} label={own('sessions')} testId="computer-sessions">
        <li ref={firstRow} className={rowClass()}>
          <div className="computer-columns h-full">
            <span className="text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] [grid-column:sign/fact] [grid-row:1/-1]">{own('glance.noSession')}</span>
            <Button size="xs" variant="fill" data-testid="computer-open-work" onClick={onWork} className="justify-self-start [grid-area:fact] @max-[860px]/list:[grid-area:1/3/3/5]">{own('glance.openWork')}</Button>
          </div>
        </li>
      </Box>
    );
  }
  const tallOf = (key: string) => DEED_ROW.head + (deeds.has(key) ? deeds.get(key)!.length * DEED_ROW.line + DEED_ROW.foot : 0);
  /** The rows together where some say what they did, each then as tall as it needs. */
  const tall = deeds.size === 0 ? 0 : shown.reduce((sum, { session }) => sum + tallOf(session.key), (count - shown.length) * DEED_ROW.head);
  const stop = shown.find(({ session }) => session.key === chosen)?.session.key ?? shown[0]?.session.key;
  const rowOf = (of: SessionFacts, index: number, lights: string) => {
    const { session, uses } = of;
    const isOpen = session.key === chosen;
    const lane = story.lanes.get(session.key);
    const did = deeds.get(session.key);
    return (
      <li key={session.key} style={tall === 0 ? undefined : { flex: `0 0 ${tallOf(session.key)}px` }} ref={index === 0 ? firstRow : undefined} data-glide={session.key} data-testid="computer-session" className={rowClass({ isOpen, canPress: canOpen })}
        onPointerEnter={() => onLight(lights)} onPointerLeave={() => onLight(null)}>
        <button type="button" data-session-row={session.key} tabIndex={session.key === stop ? 0 : -1} aria-current={isOpen || undefined} aria-label={`${own('glance.numbered', { number: session.number })} ${session.name}`} disabled={!canOpen}
          onClick={() => onOpen(isOpen ? null : session.key)} onKeyDown={walk} onFocus={(event) => onLight(isWalkedTo(event) ? lights : null)} onBlur={() => onLight(null)} className={cn('!absolute inset-x-1.25 inset-y-px rounded-card', FOCUS)} />
        <div className={cn('computer-columns pointer-events-none', did ? 'h-14' : 'h-full')}>
          <span className="flex [grid-area:sign]"><SessionTile number={session.number} hue={session.hue} size={20} /></span>
          <Name className={cn(EMPHASIS, 'text-[color:var(--color-text-primary)]')}>{session.name}</Name>
          <State of={of} checks={checks} nowMs={nowMs} />
          <span className={cn('contents', isStale && '[&>*]:text-[color:var(--color-text-tertiary)]')}><Figures uses={uses} /></span>
          {mostGb !== null ? uses && <MemoryBar gb={uses.gb} most={mostGb} ink={sessionColour(session.hue)} /> : lane && laneWidth > 0 ? <LaneOf session={session} lane={lane} window={story.window} width={laneWidth} onPress={onBlock} /> : null}
        </div>
        {did ? <ol aria-label={own('glance.did')} data-testid="computer-last-deeds" className="pointer-events-none pl-12.5 pr-3.5">{did.map((deed, at) => <FeedLine key={deed.key} event={eventOf(deed, at)} />)}</ol> : null}
      </li>
    );
  };
  const together = facts && quiet.length > 0 ? sumOf(quiet.map(({ uses }) => uses), facts) : null;
  const youngest = Math.max(...quiet.map(({ quietSinceMs }) => quietSinceMs ?? 0));
  return (
    <Box tone="raised" rows={count} weight={WEIGHT} heights={tall === 0 ? heights : { least: tall / count, most: tall / count }} label={own('sessions')} testId="computer-sessions">
      {active.map((of, index) => rowOf(of, index, of.session.key))}
      {quiet.length === 0 ? null : (
        <li ref={active.length === 0 ? firstRow : undefined} data-glide="quiet" data-testid="computer-quiet" className={rowClass()} onPointerEnter={() => onLight('sessions')} onPointerLeave={() => onLight(null)}>
          <div className="computer-columns h-full" title={own('quietFor', { age: since(youngest, nowMs) })}>
            <span className="grid size-5 place-items-center rounded-chip bg-[color:var(--color-overlay-3)] text-label leading-label text-[color:var(--color-text-primary)] [grid-area:sign]">{quiet.length}</span>
            <NameAndFact>
              <Name className="text-[color:var(--color-text-secondary)]">{own('quietSessions')}</Name>
              <Toggle testId="computer-quiet-toggle" name={own('quietSessions')} isOpen={isQuietOpen} onPress={onQuiet} />
            </NameAndFact>
            {together ? <Figures uses={together} /> : null}
            {mostGb === null ? <span className="h-7 rounded-chip bg-[color:var(--color-canvas)] [grid-area:lane]" /> : together && <MemoryBar gb={together.gb} most={mostGb} ink="var(--work-session-more)" />}
          </div>
        </li>
      )}
      {isQuietOpen ? quiet.map((of) => rowOf(of, -1, 'sessions')) : null}
    </Box>
  );
}

/** The sessions that ended lately, for a list that has the room. */
export function EndedBox({ sessions, nowMs, onOpen }: { sessions: readonly MonitorSession[]; nowMs: number; onOpen: (key: string) => void }) {
  const own = useTranslations('thisComputer');
  const since = useSince();
  if (sessions.length === 0) return null;
  const label = own('glance.endedLately');
  return (
    <>
      <Strip label={label} />
      <Box tone="raised" rows={sessions.length} heights={ENDED} label={label} testId="computer-ended">
        {sessions.map(({ key, name, number, hue, endedAtMs }) => (
          <li key={key} className={rowClass()}>
            <div className="computer-columns h-full">
              <span className="flex [grid-area:sign]"><SessionTile number={number} hue={hue} size={20} /></span>
              <Name className="text-[color:var(--color-text-primary)]">{name}</Name>
              <span className={cn('truncate [grid-column:fact/memory] [grid-row:1] @max-[860px]/list:[grid-area:fact]', QUIET)}>{own('glance.endedAgo', { age: since(endedAtMs!, nowMs) })}</span>
              <Button size="xs" variant="fill" aria-label={`${own('openSession')}: ${name}`} onClick={() => onOpen(key)} className="justify-self-end [grid-area:lane]">{own('openSession')}</Button>
            </div>
          </li>
        ))}
      </Box>
    </>
  );
}
