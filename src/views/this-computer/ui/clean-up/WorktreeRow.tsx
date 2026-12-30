import { GitBranch } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { CleanupPlan } from '@/shared/contract/work-status';
import { Button } from '@/shared/ui';
import { MiddleCut } from '@/shared/ui/middle-cut-name/middle-cut-name';
import { portsText, type ServerStops } from '@/widgets/work-monitor';

import type { CleanUpRow } from '../../model/clean-up-rows';
import { offersStop } from '../ports/ServerRows';
import { ListRow } from './ListRow';
import { RowState, type RowNow } from './RowState';
import { ServerQuestion } from './ServerQuestion';
import { SizeBar, type Goes } from './SizeBar';

const KEEP_OF_NAME = 11;

/** One worktree: what goes of it, why, and how much on the one scale of the list. */
export function WorktreeRow({ row, goes, now, scale, isDiskTold, plan, stops, place }: { row: CleanUpRow; goes: Goes; now: RowNow; scale: number; isDiskTold: boolean; plan: CleanupPlan | null; stops: ServerStops | null; place: string }) {
  const t = useTranslations('thisComputer.cleanUp');
  const act = useTranslations('workStatus.act.devServer');
  const { standing } = now;
  const server = row.server && stops ? { line: row.server, ...stops.standingOf(row.server) } : null;
  const serverSays = server?.isStopping ? act('stopping') : server?.outcome?.words;
  const isAtWork = standing.says === 'removing' || standing.says === 'clearing' || standing.says === 'puttingBack';
  return (
    <ListRow id={row.id} title={row.path} place={place} isAtWork={isAtWork} isStrong={goes !== 'nothing'} sign={<GitBranch className="size-4" />} name={<MiddleCut name={row.name} keepEnd={KEEP_OF_NAME} />}
      marks={{ 'data-testid': goes === 'nothing' ? 'clean-up-kept' : 'clean-up-row', 'data-worktree': row.id, 'data-says': standing.says ?? undefined, 'data-gone': standing.isGone || undefined, 'data-port-line': row.server?.key }}
      fact={serverSays ? <span className="truncate text-body leading-body text-[color:var(--color-text-primary)]" title={serverSays}>{serverSays}</span> : <RowState now={now} isRemoved={goes === 'whole'} plan={plan} />}>
      {server?.asked ? <ServerQuestion question={server.asked} takesFocus={stops!.takesFocus} /> : (
        <>
          {isDiskTold && standing.says !== 'putBack' ? <SizeBar row={row} goes={goes} standing={standing} scale={scale} /> : null}
          {server && offersStop(server) ? (
            <Button size="xs" variant="fill" data-testid="clean-up-stop-server" className="ml-auto" disabled={stops!.isHeld} onClick={server.ask}>
              {t.rich('stopPort', { port: portsText(server.line), figure: (chunks) => <span className="font-terminal text-code">{chunks}</span> })}
            </Button>
          ) : null}
        </>
      )}
    </ListRow>
  );
}
