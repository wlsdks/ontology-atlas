import { useEffect, useId, useRef } from 'react';
import { Plug } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { Button } from '@/shared/ui';
import { confirmStop, hasServerEnded, leaveQuestion, portsText, sessionColour, SessionTile, useAnswerGuard, useOpenFor, type PortLine, type ServerStanding, type ServerStops, type StopQuestion } from '@/widgets/work-monitor';

import { hourMarksOf, shareOfDay, sinceOf } from '../../model/ports';
import { AWAY, STEPS } from './PortCells';

const STRONG = 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
/** What a word beside a bar needs. */
const WORD = 150;
const GAP = 10;
const PORT_WIDTH = 'w-45 flex-none';
const PRESS_WIDTH = 'w-55 flex-none pr-5';
const SHOWN_PORTS = 2;

/** A server that got its one signal is not offered another while the row says what came of it. */
export const offersStop = ({ server, isStopping, outcome }: ServerStanding): boolean => server !== null && !isStopping && (outcome === null || outcome.outcome.kind === 'not-stopped');

function useSince() {
  const t = useTranslations('thisComputer.ports.since');
  const locale = useLocale();
  return (atMs: number, nowMs: number) => {
    const since = sinceOf(atMs, nowMs, locale);
    return since.on === 'day' ? t('day', { date: since.date }) : t(since.on, { time: since.time });
  };
}

/** The last 24 hours of one server; the lines of the hours run on through the gap to the next row. */
function TimeBar({ line, nowMs, width, isLast }: { line: PortLine; nowMs: number; width: number; isLast: boolean }) {
  const sinceWords = useSince();
  const { startedAtMs, session } = line;
  const lines = [...hourMarksOf(nowMs).map(({ share }) => share), 0];
  const share = startedAtMs === null ? 0 : shareOfDay(startedAtMs, nowMs);
  const bar = Math.max(4, share * width);
  const isInside = width - bar < WORD;
  return (
    <div className="relative h-full flex-1">
      {lines.map((at) => <i key={at} aria-hidden className={cn('absolute top-0 w-px bg-[color:var(--color-divider)]', isLast ? 'bottom-0' : '-bottom-1')} style={{ right: at * width }} />)}
      {startedAtMs === null ? null : (
        <>
          <span className="absolute right-0 top-1/2 h-8 -translate-y-1/2 rounded-chip" style={{ width: bar, background: session ? sessionColour(session.hue) : 'var(--work-unheld-body)' }} />
          <span className={cn('absolute top-1/2 -translate-y-1/2 whitespace-nowrap', isInside ? 'text-[color:var(--color-text-primary)]' : 'bg-[color:var(--color-elevated)] py-0.5 pl-2.5')} style={isInside ? { left: width - bar + 12 } : { right: bar + GAP }}>{sinceWords(startedAtMs, nowMs)}</span>
        </>
      )}
    </div>
  );
}

function Place({ line, isLead = false }: { line: PortLine; isLead?: boolean }) {
  const t = useTranslations('workStatus.load.tool');
  const words = [line.folder, line.script].filter(Boolean).join('/') || (line.name ?? t(line.tool));
  return <span className={cn('truncate font-mono', isLead && cn('text-body-lg', STRONG))} title={words}>{words}</span>;
}

/** The question in the row itself: Cancel has the focus, and one press sends one signal. */
function Asked({ question, takesFocus }: { question: StopQuestion; takesFocus: () => boolean }) {
  const t = useTranslations('workStatus.act');
  const own = useTranslations('thisComputer.ports');
  const { line, server, refused } = question;
  const why = useFailureLookup()(refused ?? '');
  const { ref, press, restart } = useAnswerGuard(`${server.pid}:${server.startSecond}:${refused}`);
  const cancel = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEscapeLayer({ open: true, onEscape: leaveQuestion });
  useEffect(() => {
    restart();
    if (!takesFocus()) return;
    cancel.current?.focus({ preventScroll: true });
    cancel.current?.closest('li')?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a question takes focus when it is put, not on every read after
  }, [question]);
  return (
    <div role="group" data-testid="ports-question" aria-labelledby={`${id}-ask`} aria-describedby={`${id}-does`} className="flex min-w-0 flex-1 items-center gap-4 pr-5">
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p id={`${id}-ask`} role={refused ? 'status' : undefined} className={cn('text-body-lg', STRONG)}>{t(refused ? 'devServer.notStopped' : 'devServer.ask', { port: portsText(line) })}</p>
        <p id={`${id}-does`} className="flex min-w-0 break-keep">{why ?? (line.session ? own('sessionGoesOn') : <Place line={line} />)}</p>
      </div>
      <div ref={ref} className="flex flex-none gap-2">
        <Button ref={cancel} size="sm" variant="fill" data-testid="ports-stop-cancel" className="focus:ring-2 focus:ring-inset focus:ring-[color:var(--color-indigo-focus-ring)] focus:ring-offset-0" {...press(leaveQuestion)}>{t('cancel')}</Button>
        <Button size="sm" variant="danger" data-confirm-step data-testid="ports-stop-confirm" {...press(() => void confirmStop(question))}>{t('devServer.button')}</Button>
      </div>
    </div>
  );
}

function Resting({ line, standing, isHeld, nowMs, timeWidth, isLast }: { line: PortLine; standing: ServerStanding; isHeld: boolean; nowMs: number; timeWidth: number; isLast: boolean }) {
  const t = useTranslations('thisComputer.ports');
  const act = useTranslations('workStatus.act.devServer');
  const openFor = useOpenFor();
  const sinceWords = useSince();
  const { session, holder, startedAtMs } = line;
  const { outcome, isStopping, ask } = standing;
  const who = holder === 'outside' ? t('answer.alone') : t(holder === 'agent' ? 'answer.agent' : 'answer.away');
  const said = isStopping ? act('stopping') : outcome?.words;
  return (
    <>
      <div className={cn('flex min-w-0 flex-col gap-1.5 pr-6', timeWidth > 0 && !said ? 'w-75 flex-none' : 'flex-1')}>
        {said ? <p data-testid={isStopping ? undefined : 'ports-outcome'} data-status={outcome?.outcome.kind} className={cn('break-keep text-body-lg', STRONG)}>{said}</p> : (
          <p className={cn('flex min-w-0 items-center gap-2.5 text-body-lg', STRONG)}>
            {session ? <><SessionTile number={session.number} hue={session.hue} size={24} /><span className="truncate" title={session.name}>{session.name}</span></> : <Place line={line} isLead />}
          </p>
        )}
        {outcome && hasServerEnded(outcome.outcome) ? null : <p className="flex min-w-0">{session || said ? <Place line={line} /> : <span className="truncate" title={who}>{who}</span>}</p>}
      </div>
      {said ? null : timeWidth > 0 ? <TimeBar line={line} nowMs={nowMs} width={timeWidth} isLast={isLast} /> : startedAtMs === null ? null : <span className="flex-none pr-4">{sinceWords(startedAtMs, nowMs)}</span>}
      <div className={cn('flex items-center justify-end gap-4', PRESS_WIDTH, said && 'w-auto')}>
        {said || startedAtMs === null ? null : <span className={cn('whitespace-nowrap', STRONG)}>{openFor(startedAtMs, nowMs)}</span>}
        {offersStop(standing) ? <Button size="xs" variant="fill" data-testid="ports-stop" aria-label={`${act('button')} :${portsText(line)}`} disabled={isHeld} onClick={ask}>{t('stop')}</Button> : null}
      </div>
    </>
  );
}

/** Every server on one clock of 24 hours. `timeWidth` 0: no room for the clock. */
export function ServerRows({ servers, notRead, stops, typed, nowMs, timeWidth }: { servers: readonly PortLine[] | null; notRead: string; stops: ServerStops; typed: number | null; nowMs: number; timeWidth: number }) {
  const t = useTranslations('thisComputer.ports');
  const hasClock = timeWidth > 0 && servers !== null && servers.length > 0;
  return (
    <section aria-label={t('servers')}>
      <div className={cn('relative flex h-7 items-center', STEPS, typed !== null && AWAY)}>
        <h2 tabIndex={-1} data-ports-heading className={cn('text-body-lg outline-hidden', STRONG)}>{t('servers')}</h2>
        {hasClock ? (
          <div aria-hidden className="absolute inset-y-0 right-55" style={{ width: timeWidth }}>
            {hourMarksOf(nowMs).map(({ hour, share }) => <span key={share} className="absolute top-1 translate-x-1/2 whitespace-nowrap" style={{ right: share * timeWidth }}>{t('hour', { hour })}</span>)}
            <span className="absolute right-0 top-1">{t('now')}</span>
          </div>
        ) : null}
      </div>
      {servers === null || servers.length === 0 ? <p data-testid="ports-no-servers" className={cn('mt-2.5 flex h-24 items-center rounded-chip bg-[color:var(--color-elevated)] px-4.5', STEPS, typed !== null && AWAY)}>{servers === null ? notRead : t('noServers')}</p> : (
        <ul className="mt-2.5 flex flex-col gap-1">
          {servers.map((line, index) => {
            const standing = stops.standingOf(line);
            const isAway = typed !== null && !line.ports.includes(typed) && !standing.asked && !standing.isStopping && !standing.outcome;
            return (
              <li key={line.key} tabIndex={-1} data-testid="ports-server" data-port-line={line.key} data-port={line.ports[0]}
                className={cn('flex h-24 items-center rounded-chip bg-[color:var(--color-elevated)] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]', STEPS, isAway && AWAY)}>
                <div className={cn('flex items-center gap-3 pl-4.5', PORT_WIDTH)}>
                  <Plug aria-hidden className="size-5.5 flex-none" style={line.session ? { color: sessionColour(line.session.hue) } : undefined} />
                  <span title={line.ports.join(', ')} className="flex flex-col font-mono text-question leading-question font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
                    {line.ports.slice(0, SHOWN_PORTS).map((port) => <span key={port}>{port}</span>)}
                    {line.ports.length > SHOWN_PORTS ? <span className="text-body leading-body font-normal text-[color:var(--color-text-secondary)]">{`+${line.ports.length - SHOWN_PORTS}`}</span> : null}
                  </span>
                </div>
                {standing.asked ? <Asked question={standing.asked} takesFocus={stops.takesFocus} /> : <Resting line={line} standing={standing} isHeld={stops.isHeld} nowMs={nowMs} timeWidth={timeWidth} isLast={index === servers.length - 1} />}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
