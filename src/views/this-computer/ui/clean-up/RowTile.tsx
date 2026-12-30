import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { useTranslations } from 'use-intl';

import type { CleanupPlan } from '@/shared/contract/work-status';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion/tokens';
import { Button } from '@/shared/ui';
import { MiddleCut } from '@/shared/ui/middle-cut-name/middle-cut-name';
import { portsText, type ServerStops } from '@/widgets/work-monitor';

import type { CleanUpLayout, RowTile as Tile } from '../../model/clean-up-layout';
import { gbOf, type StayLine } from '../../model/clean-up-rows';
import type { RowStanding } from '../../model/clean-up-turns';
import { offersStop } from '../ports/ServerRows';
import { SecondLine } from './SecondLine';
import { ServerQuestion } from './ServerQuestion';
import { SizeBar } from './SizeBar';
import { SizeText } from './SizeText';

const NARROW_NAME = 176;

export interface RowNow {
  standing: RowStanding;
  /** Its second line now, and the long form of it. */
  line: StayLine | null;
  detail?: string;
}

/** One worktree on the page's scale. `place` changes where a row moves to another group, which alone slides it. */
export function RowTile({ tile: { row, width, barWidth }, now: { standing, line, detail }, layout, plan, stops, place }: { tile: Tile; now: RowNow; layout: CleanUpLayout; plan: CleanupPlan | null; stops: ServerStops | null; place: string }) {
  const t = useTranslations('thisComputer.cleanUp');
  const isReduced = usePrefersReducedMotion();
  const { nameWidth, rowHeight, barHeight } = layout;
  const server = row.server && stops ? { line: row.server, ...stops.standingOf(row.server) } : null;
  const isAsked = server?.asked != null;
  let second: ReactNode = <SecondLine line={line} says={standing.says} detail={detail} plan={plan} />;
  if (server && (server.isStopping || server.outcome)) second = <ServerWords isStopping={server.isStopping} words={server.outcome?.words ?? ''} />;
  return (
    <motion.li layoutId={`clean-up:${row.id}`} layout={isReduced ? false : 'position'} layoutDependency={place} transition={MOTION.slow} tabIndex={-1}
      data-testid="clean-up-row" data-worktree={row.id} data-says={standing.says ?? undefined} data-gone={standing.isGone || undefined} data-port-line={row.server?.key}
      className="flex items-center rounded-chip bg-[color:var(--color-elevated)] pr-4 outline-hidden" style={{ width, height: rowHeight }}>
      <div className="flex-none pl-4 pr-3" style={{ width: nameWidth }}>
        <p className="flex text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]" title={row.path}><MiddleCut name={row.name} keepEnd={nameWidth === NARROW_NAME ? 9 : 11} /></p>
        {second}
      </div>
      {isAsked ? <ServerQuestion question={server.asked!} takesFocus={stops!.takesFocus} /> : (
        <>
          {standing.says === 'putBack' ? null : barWidth > 0 ? <SizeBar width={barWidth} height={barHeight} gb={gbOf(row)} standing={standing} /> : standing.isGone ? <span className="flex-none whitespace-nowrap">{t('removed')}</span> : <SizeText bytes={row.bytes} />}
          {server && offersStop(server) ? (
            <Button size="xs" variant="fill" data-testid="clean-up-stop-server" className="ml-auto" disabled={stops!.isHeld} onClick={server.ask}>
              {t.rich('stopPort', { port: portsText(server.line), figure: (chunks) => <span className="font-mono text-label">{chunks}</span> })}
            </Button>
          ) : null}
        </>
      )}
    </motion.li>
  );
}

function ServerWords({ isStopping, words }: { isStopping: boolean; words: string }) {
  const t = useTranslations('workStatus.act.devServer');
  const said = isStopping ? t('stopping') : words;
  return <p className="truncate text-[color:var(--color-text-primary)]" title={said}>{said}</p>;
}
