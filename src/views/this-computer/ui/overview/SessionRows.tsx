import type { Ref } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import { Button } from '@/shared/ui';
import { SessionTile, sumOf, useAgeWords, type Facts, type MonitorSession, type SessionFacts } from '@/widgets/work-monitor';

import type { SessionGroups } from '../../model/glance';
import type { Story } from '../../model/story';
import { LaneOf } from '../chart/LaneOf';
import { Box, QUIET, rowClass, Strip, type RowHeights } from '../frame/Box';
import { EMPHASIS, Figures, FOCUS, isWalkedTo, Name, Toggle } from './cells';

const HEIGHTS: Record<'full' | 'folded', RowHeights> = { full: { least: 40, most: 56 }, folded: { least: 48, most: 56 } };
/** With nothing under them the rows take the room of the list. */
const ALONE_AT_MOST = 144;
const ENDED = { least: 40, most: 56 };
const WEIGHT = 5;
const STATE = cn('min-w-0 truncate [grid-area:fact]', QUIET);

export function useSince() {
  const words = useAgeWords();
  return (sinceMs: number, nowMs: number) => words(stepAgeOf(sinceMs, nowMs, 'active').text);
}

/** What holds first: it waits for a person, it failed, it is quiet, it works. */
function State({ of: { session: { agent }, quietSinceMs }, nowMs }: { of: SessionFacts; nowMs: number }) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer');
  const since = useSince();
  if (agent.group === 'needsYou') return <span data-testid="computer-state" className={cn(STATE, 'text-[color:var(--color-status-warning)]')}>{t('timeline.wait')}</span>;
  if (agent.state === 'failed') return <span data-testid="computer-state" className={cn(STATE, 'text-[color:var(--color-danger-text)]')}>{t('state.failed')}</span>;
  return <span data-testid="computer-state" className={STATE}>{quietSinceMs === null ? t('group.working') : own('quietFor', { age: since(quietSinceMs, nowMs) })}</span>;
}

export interface SessionBoxProps {
  groups: SessionGroups;
  /** `null` while nothing is read: the rows then have no figures. */
  facts: Facts | null;
  isFolded: boolean;
  /** No other rows stand in the list. */
  isAlone: boolean;
  isStale: boolean;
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

export function SessionBox({ groups: { active, quiet }, facts, isFolded, isAlone, isStale, story, laneWidth, nowMs, chosen, canOpen, isQuietOpen, onQuiet, onOpen, onLight, onBlock, onWork, firstRow }: SessionBoxProps) {
  const own = useTranslations('thisComputer');
  const since = useSince();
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
  const stop = shown.find(({ session }) => session.key === chosen)?.session.key ?? shown[0]?.session.key;
  const rowOf = (of: SessionFacts, index: number, lights: string) => {
    const { session, uses } = of;
    const isOpen = session.key === chosen;
    const lane = story.lanes.get(session.key);
    return (
      <li key={session.key} ref={index === 0 ? firstRow : undefined} data-glide={session.key} data-testid="computer-session" className={rowClass({ isOpen, canPress: canOpen })}
        onPointerEnter={() => onLight(lights)} onPointerLeave={() => onLight(null)}>
        <button type="button" data-session-row={session.key} tabIndex={session.key === stop ? 0 : -1} aria-current={isOpen || undefined} aria-label={`${own('glance.numbered', { number: session.number })} ${session.name}`} disabled={!canOpen}
          onClick={() => onOpen(isOpen ? null : session.key)} onKeyDown={walk} onFocus={(event) => onLight(isWalkedTo(event) ? lights : null)} onBlur={() => onLight(null)} className={cn('!absolute inset-x-1.25 inset-y-px rounded-card', FOCUS)} />
        <div className="computer-columns pointer-events-none h-full">
          <span className="flex [grid-area:sign]"><SessionTile number={session.number} hue={session.hue} size={20} /></span>
          <Name className={cn(EMPHASIS, 'text-[color:var(--color-text-primary)]')}>{session.name}</Name>
          <State of={of} nowMs={nowMs} />
          <span className={cn('contents', isStale && '[&>*]:opacity-(--opacity-stale)')}><Figures uses={uses} /></span>
          {lane ? <LaneOf session={session} lane={lane} window={story.window} width={laneWidth} onPress={onBlock} /> : null}
        </div>
      </li>
    );
  };
  const youngest = Math.max(...quiet.map(({ quietSinceMs }) => quietSinceMs ?? 0));
  return (
    <Box tone="raised" rows={count} weight={WEIGHT} heights={isAlone ? { ...heights, most: ALONE_AT_MOST } : heights} label={own('sessions')} testId="computer-sessions">
      {active.map((of, index) => rowOf(of, index, of.session.key))}
      {quiet.length === 0 ? null : (
        <li ref={active.length === 0 ? firstRow : undefined} data-glide="quiet" data-testid="computer-quiet" className={rowClass()} onPointerEnter={() => onLight('sessions')} onPointerLeave={() => onLight(null)}>
          <div className="computer-columns h-full" title={own('quietFor', { age: since(youngest, nowMs) })}>
            <span className="grid size-5 place-items-center rounded-chip bg-[color:var(--color-overlay-3)] text-label leading-label text-[color:var(--color-text-primary)] [grid-area:sign]">{quiet.length}</span>
            <Name className="text-[color:var(--color-text-secondary)]">{own('quietSessions')}</Name>
            <Toggle testId="computer-quiet-toggle" name={own('quietSessions')} isOpen={isQuietOpen} onPress={onQuiet} />
            {facts ? <Figures uses={sumOf(quiet.map(({ uses }) => uses), facts)} /> : null}
            <span className="h-7 rounded-chip bg-[color:var(--color-canvas)] [grid-area:lane]" />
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
