import { useTranslations } from 'use-intl';

import { useResetsIn, type AccountUse, type CodexUsedLimit, type ShownCodexUse } from '@/features/agent-accounts';
import { cn } from '@/shared/lib/cn';
import { useClockTime } from '@/shared/lib/locale-text/use-clock-time';
import { usePanelOverBar } from '@/shared/lib/overlays/use-panel-over-bar';
import { useIsUsagePanelOpen, usagePanel } from '@/shared/lib/work-status/bar-panels';
import { Button } from '@/shared/ui';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';
import { Surface } from '@/shared/ui/surfaces/surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';

import { CLAUDE_MARK } from './PlanUsageLine';

const CODEX_MARK = '/acp-icons/codex-acp.svg';

export interface UsagePanelProps {
  accounts: readonly AccountUse[];
  /** Null where Codex is not here, or is not to be asked. */
  codex: ShownCodexUse | null;
  nowMs: number;
  onManageAccounts: () => void;
}

/** How much of each account's plan is used and when it starts anew, over whatever screen is open: it rises from its line in the bar. */
export function UsagePanel({ accounts, codex, nowMs, onManageAccounts }: UsagePanelProps) {
  const t = useTranslations('statusBar');
  const isOpen = useIsUsagePanelOpen();
  const panel = usePanelOverBar(usagePanel, isOpen, 'usage');
  const lacksFigure = accounts.some(({ usage }) => usage.is === 'afterAnswer');
  return (
    <Surface
      ref={panel}
      open={isOpen}
      as="section"
      origin="3rem 100%"
      // eslint-disable-next-line no-restricted-syntax -- a non-modal panel over the page; Dialog's scrim and focus trap would block the screen it reports beside
      role="dialog"
      aria-label={t('usagePanel')}
      tabIndex={-1}
      data-testid="usage-panel"
      data-over-sheet=""
      {...transientSurface('anchored')}
      className="topology-ui-scale fixed bottom-[calc(var(--app-status-bar-height,0px)+8px)] left-2 z-[var(--z-dialog)] flex max-h-[calc(100dvh-var(--app-status-bar-height,0px)-64px)] w-[min(34rem,calc(100vw-1rem))] flex-col rounded-panel border border-[color:var(--color-divider)] bg-[color:var(--color-panel)] text-body leading-body text-[color:var(--color-text-primary)] shadow-[var(--shadow-elevation-3)] outline-hidden [clip-path:inset(-104px_-104px_-8px_-8px)]"
    >
      <header className="flex h-12 flex-none items-center justify-between gap-3 pl-5 pr-3">
        <h2 className="text-body-lg leading-body-lg font-[var(--font-weight-emphasis)]">{t('usagePanel')}</h2>
        <Button size="sm" variant="ghost" data-testid="usage-manage-accounts" className="h-7 rounded-card bg-[color:var(--color-overlay-3)] px-3 font-normal" onClick={() => {
          usagePanel.close();
          onManageAccounts();
        }}>
          {t('manageAccounts')}
        </Button>
      </header>
      <ul className="scrollbar-subtle grid min-h-0 grid-cols-[fit-content(11rem)_auto_auto_minmax(3.5rem,1fr)_auto] gap-x-4 gap-y-3 overflow-y-auto overscroll-contain px-5 pb-4 pt-1">
        {accounts.map((account) => <Account key={account.id} account={account} nowMs={nowMs} />)}
        {codex ? <Codex usage={codex} nowMs={nowMs} /> : null}
      </ul>
      {lacksFigure ? <p className="flex-none border-t border-[color:var(--color-divider)] px-5 py-3 text-[color:var(--color-text-secondary)]">{t('figureComes')}</p> : null}
    </Surface>
  );
}

function Account({ account: { id, name, address, opensNewTasks, usage }, nowMs }: { account: AccountUse; nowMs: number }) {
  const t = useTranslations('statusBar');
  const called = name ?? address ?? t('terminalAccount');
  return (
    <li data-account={id} className="col-span-full grid grid-cols-subgrid items-start">
      <div className="min-w-0">
        <span className="flex h-7 items-center gap-2">
          <MakerMark src={CLAUDE_MARK} size="line" />
          <span title={called} className="min-w-0 truncate">{called}</span>
        </span>
        {opensNewTasks ? <span className="-mt-1 block truncate pl-5.25 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('forNewTasks')}</span> : null}
      </div>
      {usage.is === 'figures' ? (
        <div className="col-span-4 grid grid-cols-subgrid">
          <Limits limits={usage.limits.map(({ window, ...limit }) => ({ ...limit, name: t(window) }))} readAt={usage.readAt} isOld={usage.isOld} nowMs={nowMs} />
        </div>
      ) : (
        <span className="col-span-4 flex min-h-7 items-center text-[color:var(--color-text-tertiary)]">{t(usage.is === 'afterAnswer' ? 'noFigure' : usage.is)}</span>
      )}
    </li>
  );
}

function Codex({ usage, nowMs }: { usage: ShownCodexUse; nowMs: number }) {
  const t = useTranslations('statusBar');
  const nameOf = ({ lasts }: CodexUsedLimit) => {
    if (lasts.kind === 'week') return t('weekly');
    return lasts.kind === 'untold' ? t('limit') : t(lasts.kind, { count: lasts.count });
  };
  return (
    <li data-account="codex" className="col-span-full grid grid-cols-subgrid items-start">
      <span className="flex h-7 min-w-0 items-center gap-2">
        <MakerMark src={CODEX_MARK} size="line" />
        <span className="min-w-0 truncate">Codex</span>
      </span>
      {usage.is === 'figures' ? (
        <div className="col-span-4 grid grid-cols-subgrid">
          <Limits limits={usage.limits.map((limit) => ({ ...limit, name: nameOf(limit) }))} readAt={usage.readAt} isOld={usage.isOld} nowMs={nowMs} />
        </div>
      ) : (
        <span className="col-span-4 flex min-h-7 items-center text-[color:var(--color-text-tertiary)]">{t(usage.is === 'asking' ? 'askingCodex' : 'notGiven')}</span>
      )}
    </li>
  );
}

type Limit = Omit<CodexUsedLimit, 'lasts'> & { name: string };

/** Figures read long ago are drawn back, and say when they were read in place of when they start anew. */
function Limits({ limits, readAt, isOld, nowMs }: { limits: readonly Limit[]; readAt: number; isOld: boolean; nowMs: number }) {
  const t = useTranslations('statusBar');
  const tUsage = useTranslations('navRail.usage');
  const clock = useClockTime(nowMs);
  const resetsIn = useResetsIn(nowMs);
  return limits.map(({ name, percent, level, resetsAt }, index) => {
    const needsPerson = level === 'warning' && !isOld;
    const resets = resetsAt === null ? null : resetsIn(resetsAt);
    return (
      // Two limits may last as long, and so have one name.
      <div key={`${index} ${name}`} className="col-span-full grid h-7 grid-cols-subgrid items-center">
        <span className="text-[color:var(--color-text-secondary)]">{name}</span>
        <span className={cn('tabular-nums', needsPerson ? 'text-[color:var(--color-status-warning)]' : isOld && 'text-[color:var(--color-text-tertiary)]')}>{t('used', { percent })}</span>
        <span aria-hidden className="h-2 overflow-hidden rounded-micro bg-[color:var(--color-overlay-2)]">
          <span
            className={cn('block h-full origin-left transition-transform duration-[var(--motion-base)] motion-reduce:transition-none', needsPerson ? 'bg-[color:var(--color-status-warning)]' : isOld ? 'bg-[color:var(--color-text-quaternary)]' : 'bg-[color:var(--color-text-secondary)]')}
            style={{ transform: `scaleX(${Math.min(100, percent) / 100})` }}
          />
        </span>
        <span title={resetsAt === null ? undefined : tUsage('resets', { time: clock(resetsAt) })} className="text-right tabular-nums text-[color:var(--color-text-tertiary)]">{isOld ? tUsage('asOf', { time: clock(readAt) }) : resets}</span>
      </div>
    );
  });
}
