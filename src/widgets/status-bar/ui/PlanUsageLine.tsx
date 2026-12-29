import { useTranslations } from 'use-intl';

import { usePlanUsage, type PlanUsage } from '@/features/agent-accounts';
import { cn } from '@/shared/lib/cn';
import { useClockTime } from '@/shared/lib/locale-text/use-clock-time';
import { useViewportBelow } from '@/shared/lib/use-viewport-below';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';

import { BAR_ITEM_CLASS } from './bar-item';
import { Gauge } from './Gauge';

const CLAUDE_MARK = '/acp-icons/claude-acp.svg';

/** How much of each Claude plan is used, one press from the accounts, or what brings the first figure. */
export function PlanUsageLine({ onOpen }: { onOpen: () => void }) {
  const t = useTranslations('statusBar');
  const { accounts, needs, nowMs } = usePlanUsage();
  const tUsage = useTranslations('navRail.usage');
  const clock = useClockTime(nowMs);
  const nameOf = ({ name }: PlanUsage) => name ?? t('terminalAccount');
  const hasRoomForTwo = !useViewportBelow(1280);
  const hasRoomForThree = !useViewportBelow(1600);
  if (accounts.length === 0) {
    if (needs === null) return null;
    return (
      <button type="button" data-testid="status-bar-usage" data-needs={needs} onClick={onOpen} className={BAR_ITEM_CLASS}>
        <MakerMark src={CLAUDE_MARK} size="line" />
        {t(needs === 'signIn' ? 'usageSignIn' : 'usageAfterWork')}
      </button>
    );
  }
  const shown = accounts.slice(0, hasRoomForThree ? 3 : hasRoomForTwo ? 2 : 1);
  const more = accounts.length - shown.length;
  const titleOf = (account: PlanUsage) => {
    const { limits, isOld, readAt } = account.usage;
    return [nameOf(account), ...limits.map(({ window, percent, resetsAt }) => `${t(window)} ${percent}%, ${tUsage('resets', { time: clock(resetsAt) })}`), ...(isOld ? [tUsage('asOf', { time: clock(readAt) })] : [])].join('\n');
  };
  return (
    <button type="button" data-testid="status-bar-usage" aria-label={`${t('usage')}: ${accounts.map(titleOf).join('. ').replaceAll('\n', ', ')}`} title={accounts.map(titleOf).join('\n\n')} onClick={onOpen} className={cn(BAR_ITEM_CLASS, 'min-w-0 gap-5')}>
      {shown.map((account) => (
        <span key={account.id} data-account={account.id} className={cn('flex flex-none items-center gap-2.5', account.usage.isOld && 'opacity-55')}>
          <span className="flex items-center gap-1.5">
            <MakerMark src={CLAUDE_MARK} size="line" />
            {accounts.length > 1 ? <span className="max-w-28 truncate">{nameOf(account)}</span> : null}
          </span>
          {account.usage.limits.map(({ window, percent, level }) => <Gauge key={window} name={t(window)} percent={percent} needsPerson={level === 'warning'} />)}
        </span>
      ))}
      {more > 0 ? <span className="tabular-nums">+{more}</span> : null}
    </button>
  );
}
