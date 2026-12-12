import { useFormatter, useNow } from 'use-intl';

import {
  setHarnessImproveEnabled,
  setHarnessImproveInterval,
  type HarnessImproveState,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { Button } from '@/shared/ui';
import { StateDot, type StateTone } from '@/shared/ui/measure';

import { checkedAgoMs, nextCheckHours } from '../../lib/improve-format';
import { ImproveInterval, intervalHours } from './ImproveInterval';
import type { ImproveT } from './improve-text';

const MINUTE_MS = 60_000;

/** A check at work reads as live; every other state is a settled fact. */
const STATUS_TONE: Readonly<Record<HarnessImproveState['status']['kind'], StateTone>> = {
  never: 'fine',
  checked: 'fine',
  nothing: 'fine',
  checking: 'live',
  paused: 'live',
  due: 'fine',
  off: 'fine',
  unsupported: 'fine',
};

/**
 * The status line's words: what the check is doing, or when it last ended and how many sessions it
 * read. A finished check names when it ended against a clock that ticks once a minute;
 * `checkedAgoMs` reads anything under a minute, or past that clock, as just now. Subagent runs and
 * files left unread are counted behind What the last check read, not here.
 */
function statusText(state: HarnessImproveState, t: ImproveT, format: ReturnType<typeof useFormatter>, now: Date): string {
  const { kind, done, total, checkedAtMs } = state.status;
  switch (kind) {
    case 'checked':
    case 'nothing': {
      if (checkedAtMs === null) return t('status.never');
      const ago = checkedAgoMs(checkedAtMs, now.getTime());
      const checked = ago === null ? t('status.checkedJustNow') : t('status.checked', { time: format.relativeTime(new Date(checkedAtMs), now) });
      if (kind === 'nothing') {
        return [checked, t('status.next', { hours: nextCheckHours(checkedAtMs, now.getTime(), intervalHours(state.read.interval)) })].join(' · ');
      }
      return [checked, t('status.read', { count: state.read.sessions })].join(' · ');
    }
    case 'checking':
    case 'paused':
      return t(`status.${kind}`, { done, total });
    case 'unsupported':
      return t('windows.body');
    default:
      return t(`status.${kind}`);
  }
}

/** The second line under a finished check: main sessions it left until they end, or nothing. */
function waitingText(state: HarnessImproveState, t: ImproveT): string | null {
  const { kind, checkedAtMs } = state.status;
  const finished = (kind === 'checked' || kind === 'nothing') && checkedAtMs !== null;
  return finished && state.read.waitingSessions > 0 ? t('status.waitingSessions', { count: state.read.waitingSessions }) : null;
}

/**
 * Improve's status row: what the check is doing or when it last ended, how often it runs, and
 * Check now beside that popover, never inside it. Pressing Check now closes the popover first.
 * `bare` drops the row's plane and the words for a repository never checked, where the block
 * around it already says so.
 */
export function ImproveStatus({
  state,
  bare = false,
  t,
  onCheckNow,
  onChanged,
}: {
  state: HarnessImproveState;
  bare?: boolean;
  t: ImproveT;
  onCheckNow: () => void;
  onChanged: () => void;
}) {
  const format = useFormatter();
  const now = useNow({ updateInterval: MINUTE_MS });
  const menu = useDismissibleMenu({ closeOnFocusAway: true });
  const { kind } = state.status;
  const unsupported = kind === 'unsupported';
  const canCheck = !unsupported && kind !== 'checking';
  const showText = !(bare && kind === 'never');
  const write = async (action: Promise<void>) => {
    try {
      await action;
    } finally {
      onChanged();
    }
  };
  const waiting = waitingText(state, t);
  const text = showText ? (
    <div className="flex min-w-0 flex-col gap-0.5">
      <p
        role="status"
        data-testid="harness-improve-status"
        data-status={kind}
        className="min-w-0 text-body tabular-nums text-[color:var(--color-text-secondary)]"
      >
        <StateDot tone={STATUS_TONE[kind]}>
          <span>{statusText(state, t, format, now)}</span>
        </StateDot>
      </p>
      {waiting ? (
        <p data-testid="harness-improve-waiting" className="pl-4 text-label tabular-nums text-[color:var(--color-text-tertiary)]">
          {waiting}
        </p>
      ) : null}
    </div>
  ) : null;
  const checkNow = canCheck ? (
    <Button
      variant="outline"
      size="sm"
      data-testid="harness-improve-check-now"
      onClick={() => {
        menu.setOpen(false);
        onCheckNow();
      }}
    >
      {t('action.checkNow')}
    </Button>
  ) : null;
  const interval = (
    <ImproveInterval
      interval={state.read.interval}
      enabled={state.read.enabled}
      menu={menu}
      onSwitch={(enabled) => write(setHarnessImproveEnabled(enabled))}
      onChoose={(next) => write(setHarnessImproveInterval(next))}
    />
  );
  /* Never checked, Check now leads: it is the block's one action. On the row it follows the interval. */
  const controls = unsupported ? null : (
    <div className="flex flex-none items-center gap-2">
      {bare ? checkNow : interval}
      {bare ? interval : checkNow}
    </div>
  );
  if (bare) {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="harness-improve-status-row">
        {controls}
        {text}
      </div>
    );
  }
  return (
    <div
      data-testid="harness-improve-status-row"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] py-2 pl-3.5 pr-2"
    >
      {text}
      {controls}
    </div>
  );
}
