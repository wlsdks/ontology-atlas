import { useLayoutEffect, type MouseEvent } from 'react';
import { GitBranch, Monitor, Plug } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useCodexUse, usePlanUsage } from '@/features/agent-accounts';
import { cn } from '@/shared/lib/cn';
import { hostPlatformFrom } from '@/shared/lib/desktop-shell/host-platform';
import { useLoadReadEnabled } from '@/shared/lib/preferences/work-status-preferences';
import { usagePanel, useIsUsagePanelOpen } from '@/shared/lib/work-status/bar-panels';
import { useThisComputer, type ThisComputer } from '@/shared/lib/work-status/this-computer';
import { useWorkInTheBar } from '@/shared/lib/work-status/work-in-the-bar';

import { BAR_ITEM_CLASS } from './bar-item';
import { Gauge } from './Gauge';
import { PlanUsageLine } from './PlanUsageLine';
import { UsagePanel } from './UsagePanel';

/** The bar's own height, for what hangs at the foot of the window and has to stand above it. */
const HEIGHT_PX = 32;
const HEIGHT_VAR = '--app-status-bar-height';

export interface StatusBarProps {
  /** The panel stands over the screen. */
  isComputerOpen: boolean;
  /** The screen is the computer's own page, where no panel opens. */
  isOnComputer: boolean;
  isOnTrees: boolean;
  onComputer: () => void;
  onTrees: () => void;
  onManageAccounts: () => void;
}

/** The second press of a double click would take back what the first one opened. */
const once = (press: () => void) => (event: MouseEvent) => {
  if (event.detail < 2) press();
};

/** Along the foot of the window on every screen of the app: how much of the plans is used, and what this computer does. */
export function StatusBar({ isComputerOpen, isOnComputer, isOnTrees, onComputer, onTrees, onManageAccounts }: StatusBarProps) {
  const t = useTranslations('statusBar');
  const isLoadOn = useLoadReadEnabled();
  const computer = useThisComputer(isLoadOn);
  const work = useWorkInTheBar();
  const isUsageOpen = useIsUsagePanelOpen();
  const plans = usePlanUsage(isUsageOpen);
  const codex = useCodexUse(isUsageOpen, plans.nowMs);
  // Known without a reading, which nobody asks for while it is off.
  const isUnreadLinux = !isLoadOn && hostPlatformFrom(navigator.userAgent) === 'linux';
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    style.setProperty(HEIGHT_VAR, `${HEIGHT_PX}px`);
    return () => void style.removeProperty(HEIGHT_VAR);
  }, []);
  return (
    <>
    <UsagePanel accounts={plans.listed} codex={codex} nowMs={plans.nowMs} onManageAccounts={onManageAccounts} />
    <section aria-label={t('label')} data-testid="status-bar" className="z-10 flex flex-none items-center justify-between gap-4 bg-[color:var(--color-canvas)] px-2 text-label leading-label text-[color:var(--color-text-tertiary)]" style={{ height: HEIGHT_PX }}>
      <PlanUsageLine plans={plans} isOpen={isUsageOpen} onPress={once(usagePanel.toggle)} />
      <span className="ml-auto flex flex-none items-center gap-1">
        {/* First, so that what stands always keeps its place when this comes and goes. */}
        {work?.freeGb == null ? null : <button type="button" data-testid="work-disk" data-place="computer" onClick={once(onComputer)} className={cn(BAR_ITEM_CLASS, 'tabular-nums text-[color:var(--color-status-warning)]')}>{t('diskLow', { free: work.freeGb })}</button>}
        <button type="button" data-testid="work-worktrees" data-place="worktrees" aria-current={isOnTrees ? 'page' : undefined} title={work?.trees ? t('worktreesTitle', { count: work.trees.count, says: work.trees.says ?? 'none' }) : undefined} onClick={once(onTrees)} className={BAR_ITEM_CLASS}>
          <GitBranch aria-hidden size={13} />
          {t('worktrees')}
        </button>
        {computer === 'none' || isUnreadLinux ? null : (
          <button type="button" data-testid="work-computer" data-place="computer" {...(isOnComputer ? { 'aria-current': 'page' as const } : { 'aria-expanded': isComputerOpen, 'aria-haspopup': 'dialog' as const })} onClick={once(onComputer)} className={cn(BAR_ITEM_CLASS, 'gap-3.5')}>
            <span className="flex items-center gap-1.5"><Monitor aria-hidden size={13} />{t('computer')}</span>
            {isLoadOn ? <Figures computer={computer} /> : <span>{t('off')}</span>}
          </button>
        )}
      </span>
    </section>
    </>
  );
}

function Figures({ computer }: { computer: Exclude<ThisComputer, 'none'> }) {
  const t = useTranslations('statusBar');
  if (typeof computer === 'string') return <span>{t(computer)}</span>;
  return (
    <>
      <Gauge name={t('cpu')} percent={computer.cpuPercent} needsPerson={false} />
      <Gauge name={t('memory')} percent={computer.memoryPercent} needsPerson={computer.isMemoryShort} />
      {computer.ports === null ? null : (
        <span className="flex items-center gap-1.5"><Plug aria-hidden size={13} />{t('ports')}<span className="min-w-[2ch] tabular-nums text-[color:var(--color-text-secondary)]">{computer.ports}</span></span>
      )}
    </>
  );
}
