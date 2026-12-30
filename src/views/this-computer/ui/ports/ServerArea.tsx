import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';
import { josa } from '@/shared/lib/locale-text/ko-josa';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { Button } from '@/shared/ui';
import { buttonVariants } from '@/shared/ui/controls/button';
import { confirmStop, leaveQuestion, portsText, SessionTile, useAnswerGuard, useOpenFor, type Monitor, type MonitorSession, type PortLine, type ServerStops, type StopQuestion } from '@/widgets/work-monitor';

import { memoryWords, sinceOf } from '../../model/ports';
import { AreaBody, AreaHead, Card, FactList } from '../frame/AreaParts';
import { CopyButton, type Copier } from './copying';
import { PORT_FACE } from './row-parts';
import { hasStopped, offersStop, useServerName } from './ServerRows';
import { SessionsHere } from './SessionsHere';

/** A folder with a longer name is not named in a sentence, which would take a second line. */
const NAMED_UP_TO = { wide: 26, narrow: 11 };

export const addressOf = (port: number): string => `http://localhost:${port}`;

/** The port, then whose it is. */
export const PortTitle = ({ port, children }: { port: number; children?: ReactNode }) => (
  <><span tabIndex={-1} data-ports-heading className="font-terminal outline-hidden">{port}</span>{children === undefined ? null : <span className="ml-3">{children}</span>}</>
);

/** Under the head, from one side of the words to the other. */
export const FactsPlain = ({ children }: { children: ReactNode }) => <div className="flex-none px-4.5 pb-1">{children}</div>;

const Line = ({ children }: { children: ReactNode }) => <div className="mt-3.5 flex min-h-9 items-center gap-2 text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">{children}</div>;

/** Cancel has the focus, and one press sends one signal. */
function Asked({ question, takesFocus }: { question: StopQuestion; takesFocus: () => boolean }) {
  const t = useTranslations('workStatus.act');
  const { line, server, refused } = question;
  const why = useFailureLookup()(refused ?? '');
  const { ref, press, restart } = useAnswerGuard(`${server.pid}:${server.startSecond}:${refused}`);
  const cancel = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEscapeLayer({ open: true, onEscape: leaveQuestion });
  useEffect(() => {
    restart();
    if (takesFocus()) cancel.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a question takes focus when it is put, not on every read after
  }, [question]);
  return (
    <div role="group" data-testid="ports-question" aria-labelledby={id} className="mt-3.5 flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2">
      <p id={id} role={refused ? 'status' : undefined} className="min-w-0 flex-auto break-keep text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">
        {t(refused ? 'devServer.notStopped' : 'devServer.ask', { port: portsText(line) })}
        {why ? ` ${why}` : null}
      </p>
      <div ref={ref} className="ml-auto flex flex-none gap-2">
        <Button ref={cancel} size="sm" variant="ghost" data-testid="ports-stop-cancel" className="focus:ring-2 focus:ring-inset focus:ring-[color:var(--color-indigo-focus-ring)] focus:ring-offset-0" {...press(leaveQuestion)}>{t('cancel')}</Button>
        <Button size="sm" variant="danger" data-confirm-step data-testid="ports-stop-confirm" {...press(() => void confirmStop(question))}>{t('devServer.button')}</Button>
      </div>
    </div>
  );
}

/** Whoever started it, and nobody where that is not known: who works in its folder says nothing of it. */
function StartedBy({ line: { session, holder } }: { line: PortLine }) {
  const t = useTranslations('thisComputer.ports');
  if (session) return <span className="flex min-w-0 items-center gap-2.5"><SessionTile number={session.number} hue={session.hue} size={20} /><span title={session.name} className="truncate">{session.name}</span></span>;
  return <>{holder === 'agent' ? t('answer.agent') : holder === 'outsideAgent' ? t('answer.away') : t('fact.notFound')}</>;
}

function OnSince({ atMs, nowMs }: { atMs: number; nowMs: number }) {
  const t = useTranslations('thisComputer.ports');
  const openFor = useOpenFor();
  const since = sinceOf(atMs, nowMs, useLocale());
  const words = since.on === 'today' ? since.time : since.on === 'day' ? t('since.day', { date: since.date }) : t('since.yesterday', { time: since.time });
  return <span>{words}<span className="ml-2.5 text-[color:var(--color-text-tertiary)]">{openFor(atMs, nowMs)}</span></span>;
}

interface ServerAreaProps {
  line: PortLine;
  port: number;
  monitor: Monitor;
  stops: ServerStops;
  sessions: readonly MonitorSession[];
  /** What gives the keyboard back once a question is gone. */
  areaRef: RefObject<HTMLDivElement | null>;
  copier: Copier;
  /** The area has no room for a long name in its head. */
  isNarrow: boolean;
}

/** One server that runs: where it answers, what it is, and its stop. */
export function ServerArea({ line, port, monitor, stops, sessions, areaRef, copier, isNarrow }: ServerAreaProps) {
  const t = useTranslations('thisComputer.ports');
  const act = useTranslations('workStatus.act.devServer');
  const nameOf = useServerName();
  const standing = stops.standingOf(line);
  const { asked, isStopping, outcome } = standing;
  const isGone = hasStopped(standing);
  const name = nameOf(line);
  const { folder, memoryBytes, startedAtMs } = line;
  const facts = [
    { name: t('fact.program'), value: <Program line={line} withScript={isNarrow} /> },
    ...(folder === null ? [] : [{ name: t('worktree'), value: <span title={folder} className="truncate">{folder}</span> }]),
    ...(memoryBytes === null || isGone ? [] : [{ name: t('fact.memory'), value: memoryWords(memoryBytes) }]),
    ...(startedAtMs === null || isGone ? [] : [{ name: t('fact.since'), value: <OnSince atMs={startedAtMs} nowMs={monitor.nowMs} /> }]),
    ...(isGone ? [] : [{ name: t('fact.startedBy'), value: <StartedBy line={line} /> }]),
  ];
  const stop = offersStop(standing) || isStopping ? <Button size={isNarrow ? 'xs' : 'sm'} variant="fill" data-stop data-testid="ports-stop" busy={isStopping} busyLabel={act('stopping')} disabled={stops.isHeld || asked !== null} onClick={standing.ask}>{act('button')}</Button> : null;
  const second = asked ? <Asked question={asked} takesFocus={stops.takesFocus} />
    : outcome ? <Line><p data-testid="ports-area-outcome" className="break-keep">{outcome.words}</p></Line>
    : (
      <Line>
        <span data-testid="ports-address" className={`${PORT_FACE} flex h-9 min-w-0 flex-1 items-center truncate rounded-chip border border-[color:var(--color-border-strong)] bg-(--frame-canvas) px-3.5`}>{addressOf(port)}</span>
        <CopyButton text={addressOf(port)} copier={copier} />
      </Line>
    );
  return (
    <div ref={areaRef} className="contents">
    <div tabIndex={-1} data-port-line={line.key} data-testid="ports-server-area" className="motion-swap-in flex min-h-0 flex-1 flex-col outline-hidden">
      <AreaHead
        title={<PortTitle port={port}>{name}</PortTitle>}
        second={second}
        actions={isGone ? undefined : (
          <>
            {isNarrow ? null : stop}
            <a href={addressOf(port)} target="_blank" rel="noreferrer" data-testid="ports-open" className={buttonVariants({ variant: 'primary', size: 'sm' })}>{t('open')}</a>
          </>
        )} />
      <AreaBody>
        <FactsPlain><FactList facts={facts} /></FactsPlain>
        {stop ? (
          <Card label={t('ifStopped')} aside={isNarrow ? stop : undefined}>
            <FactList facts={[
              { name: t('stops.access'), value: t(isNarrow ? 'stops.accessShort' : 'stops.accessWhat', { port: String(port), josa: josa(String(port), 'subject') }) },
              { name: t('stops.port'), value: t('stops.portWhat', { ports: line.ports.join(', '), josa: josa(String(line.ports.at(-1)), 'subject') }) },
              ...(folder === null ? [] : [{ name: t('stops.files'), value: <span title={folder}>{folder.length <= NAMED_UP_TO[isNarrow ? 'narrow' : 'wide'] ? t('stops.filesOf', { folder }) : t('stops.filesHere')}</span> }]),
            ]} />
          </Card>
        ) : null}
        {folder === null ? null : <SessionsHere place={folder.split('/')[0]!} sessions={sessions} monitor={monitor} />}
      </AreaBody>
    </div>
    </div>
  );
}

/** A narrow head cuts the name of the script, so it stands here whole. */
function Program({ line: { tool, name, script }, withScript }: { line: PortLine; withScript: boolean }) {
  const t = useTranslations('workStatus.load.tool');
  const words = name ?? t(tool);
  if (!withScript || script === null) return <>{words}</>;
  return <span className="min-w-0 py-1 wrap-anywhere">{script}<span className="ml-2.5 text-[color:var(--color-text-tertiary)]">{words}</span></span>;
}
