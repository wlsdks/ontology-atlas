import { useId, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { groupedBy } from '@/shared/lib/grouped-by';
import { Button, buttonVariants, LiveAnnouncer } from '@/shared/ui';

import type { MonitorSession } from '../../model/monitor-view';
import { SessionTile } from '../SessionTile';
import { AppRows } from './AppRows';
import { PART_FOCUS_CLASS, PORT_GROUP_CLASS } from './port-row';
import { portsText, type PortLine } from './port-lines';
import { ServerBar, type SaidOfServer } from './ServerBar';
import { SMALL_BUTTON_CLASS } from './small-button';
import { StopQuestion } from './StopQuestion';
import { useServerStops, type StopOutcome } from './use-server-stops';

/** Only a stop that sent nothing says so without a port. */
const saidOf = ({ outcome: { kind }, words }: StopOutcome): SaidOfServer => ({
  words: <p data-testid="monitor-stop-outcome" data-status={kind} className="break-keep text-[color:var(--color-text-primary)]">{words}</p>,
  hidesPorts: kind !== 'not-stopped',
});

/** Which programs listen on ports, a session's first; the one place of Monitor that ends something. */
export function PortList({ root, lines, begunAfterMs, notRead, selected, offersStand, dim, nowMs }: {
  root: string;
  /** `null`: no list in this sample, which `notRead` says. */
  lines: readonly PortLine[] | null;
  /** The sample `lines` are from began no earlier. */
  begunAfterMs: number | null;
  notRead: string;
  selected: MonitorSession | null;
  /** The offers in `lines` can still be taken up. */
  offersStand: boolean;
  /** The rows are from an earlier sample; a stop still answers for the server as it is now. */
  dim: boolean;
  nowMs: number;
}) {
  const t = useTranslations('workStatus');
  const list = useRef<HTMLElement>(null);
  const { servers, apps, standingOf, isHeld, takesFocus, announced } = useServerStops({ root, list, lines, begunAfterMs, offersStand, nowMs });
  const headings = useId();
  const stopLabel = t('resources.stop');
  const whose = { outsideAgent: t('resources.outsideAgent'), agent: t('tool.unknown'), macos: t('resources.macos'), outside: t('resources.outside') };
  const groups = [...groupedBy(servers ?? [], ({ session, holder }) => session?.key ?? holder)];
  return (
    <section ref={list} data-testid="monitor-ports" aria-label={t('resources.ports')} className="min-w-0 text-body leading-body">
      <h3 tabIndex={-1} data-ports-heading className="sr-only">{t('resources.ports')}</h3>
      {servers === null || (servers.length === 0 && apps.length === 0) ? <p className="text-[color:var(--color-text-tertiary)]">{servers === null ? notRead : t('resources.noPorts')}</p> : null}
      {groups.map(([group, own]) => {
        const { session: holder, holder: kind } = own[0]!;
        return (
        <div key={group} className="mt-2 first-of-type:mt-0">
          <h4 id={`${headings}:${group}`} className={PORT_GROUP_CLASS}>
            {holder ? <><SessionTile number={holder.number} hue={holder.hue} /><span title={holder.name} className="truncate">{holder.name}</span></> : kind === 'session' ? null : whose[kind]}
          </h4>
          <ul aria-labelledby={`${headings}:${group}`}>
          {own.map(line => {
            const { session } = line;
            const { asked, isStopping, outcome, server, ask } = standingOf(line);
            const marked = session !== null && session.key === selected?.key;
            return (
              <li key={line.key} tabIndex={-1} data-testid="monitor-port" data-port-line={line.key} data-port={line.ports[0]} data-marked={marked || undefined}
                className={cn(PART_FOCUS_CLASS, 'text-[color:var(--color-text-secondary)]', marked && '-mx-2 rounded-card bg-[color:var(--color-overlay-3)] px-2')}>
                <ServerBar line={line} said={isStopping ? { words: t('act.devServer.stopping'), hidesPorts: false } : outcome && saidOf(outcome)} dim={dim} nowMs={nowMs} action={
                  asked ? <span aria-hidden className={cn(buttonVariants({ size: 'sm', variant: 'ghost' }), SMALL_BUTTON_CLASS, 'invisible')}>{stopLabel}</span>
                  : server || isStopping ? (
                    <Button size="sm" variant="ghost" data-testid="monitor-stop-server" aria-label={`${t('act.devServer.button')} :${portsText(line)}`} disabled={isHeld} className={SMALL_BUTTON_CLASS} onClick={ask}>
                      {stopLabel}
                    </Button>
                  ) : null} />
                {asked ? <StopQuestion question={asked} takesFocus={takesFocus} /> : null}
              </li>
            );
          })}
          </ul>
        </div>
        );
      })}
      {apps.length > 0 ? <AppRows apps={apps} dim={dim} nowMs={nowMs} /> : null}
      <LiveAnnouncer message={announced} />
    </section>
  );
}
