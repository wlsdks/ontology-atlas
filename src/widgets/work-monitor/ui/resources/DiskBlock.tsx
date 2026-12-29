import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { worktreeGroupsOf } from '@/shared/lib/work-status/signals/worktree-groups';
import { isCleanupAvailable } from '@/shared/lib/work-status/tauri-cleanup';
import { Button, LiveAnnouncer } from '@/shared/ui';

import type { Monitor } from '../../model/monitor-view';
import { useAnswerGuard } from '../ask/use-answer-guard';
import { useCleanupPress } from '../use-cleanup-press';
import { useCommitAge } from '../use-commit-age';
import { diskFiguresOf, diskRowOf, offersRule, type DiskButton, type DiskFigures, type DiskLine } from './disk-row';
import { DiskRuleRow } from './DiskRuleRow';
import { diskNow, markSaid, pressClear, pressStop, type DiskRun } from './disk-run';
import { Meter, WholePart } from './Meter';
import { SMALL_BUTTON_CLASS } from './small-button';
import { usedFigure } from './used-figure';

export const FREE_INK: Record<DiskFigures['tone'], string> = {
  plain: 'text-[color:var(--color-text-primary)]',
  low: 'text-[color:var(--color-status-warning)]',
  full: 'text-[color:var(--workshop-act-text)]',
};

/** How many merged worktrees can go; none where the cleanup is not offered. */
function useMergedCount({ worktrees, activity, sessions }: Pick<Monitor, 'worktrees' | 'activity' | 'sessions'>): number {
  return useMemo(() => {
    if (!isCleanupAvailable() || worktrees.length < 2) return 0;
    return worktreeGroupsOf(worktrees, activity, sessions).find(({ key }) => key === 'merged')?.lines.length ?? 0;
  }, [worktrees, activity, sessions]);
}

/** How the clear that ended last came out, in the words it ended with: later ages of the same line are not said again. */
function useSaid({ endings, said }: DiskRun, line: DiskLine | undefined, words: string): string {
  const [last, setLast] = useState({ ending: said, words: '' });
  if (line && endings > last.ending && line.key !== 'measuring' && line.key !== 'clearing') setLast({ ending: endings, words });
  useEffect(() => markSaid(last.ending), [last.ending]);
  return last.words;
}

function useLineWords(nowMs: number) {
  const t = useTranslations('workStatus');
  const age = useCommitAge();
  return (line: DiskLine): string => {
    if (line.key === 'ruleChecked') return t('disk.rule.checked');
    if (line.key === 'ruleMissed') return t('disk.rule.missed', { age: age(nowMs - line.sinceMs) });
    if (line.key === 'line') return t('disk.line', { size: line.sizeGb });
    if (line.key === 'result' || line.key === 'resultShort' || line.key === 'ruleResult') {
      return t(line.key === 'ruleResult' ? 'disk.rule.result' : `disk.${line.key}`, { when: t('age.ago', { age: age(nowMs - Date.parse(line.endedAt)) }), size: line.sizeGb });
    }
    return t(`disk.${line.key}`);
  };
}

/** Clear and Stop take each other's place, so both are as wide as the wider one. */
function PairedLabel({ label, other }: { label: string; other: string }) {
  return (
    <span className="grid justify-items-center">
      <span>{label}</span>
      <span aria-hidden data-holds={other} className="invisible h-0 overflow-hidden before:content-[attr(data-holds)]" />
    </span>
  );
}

const HEIGHT = 'h-12';

/** The light part of the disk's bar, and beside the words that name it. */
export const ClearableMark = () => <i aria-hidden data-testid="monitor-disk-mark" className="h-3.5 w-1 flex-none rounded-micro bg-[color:var(--color-text-primary)]" />;

/** How much of the disk is in use; nothing until it is read, or where Atlas offers nothing for it. */
export function DiskMeter({ run }: { run: DiskRun }) {
  const t = useTranslations('workStatus');
  const disk = diskNow(run);
  if (!disk) return null;
  const { totalGb, freeGb, tone, usedShare, clearableShare } = diskFiguresOf(disk);
  return (
    <Meter id="disk" name={t('resources.disk')} dim={false}
      figure={t.rich('resources.usedOf', { used: totalGb - freeGb, total: totalGb, unit: t('resources.gb'), figure: usedFigure })}
      bar={<WholePart share={usedShare} clearable={clearableShare} settles={run.hasFreed} />}
      left={<span data-testid="monitor-disk-free" data-tone={tone} className={tone === 'plain' ? undefined : FREE_INK[tone]}>{t('resources.left', { left: String(freeGb) })}</span>} />
  );
}

/** What of the disk is build output that can go and the press that clears it; on the page also the rule that does so by itself. */
export function DiskBlock({ monitor, run, place: stands }: { monitor: Pick<Monitor, 'root' | 'nowMs' | 'baseBranch' | 'worktrees' | 'activity' | 'sessions'>; run: DiskRun; place: 'page' | 'panel' }) {
  const t = useTranslations('workStatus');
  const { root, nowMs, baseBranch } = monitor;
  const merged = useMergedCount(monitor);
  const cleanUp = useCleanupPress(root, baseBranch, t('disk.cleanUp', { count: merged }));
  const disk = diskNow(run);
  const row = disk && diskRowOf(disk, merged > 0 || cleanUp.isHiddenRun, nowMs);
  const wordsOf = useLineWords(nowMs);
  const said = useSaid(run, row?.line, row ? wordsOf(row.line) : '');
  const button = row?.button ?? null;
  const { ref, press } = useAnswerGuard(button === null ? '' : 'step' in button ? `${button.kind}:${button.step}` : button.kind);
  const note = useId();

  // A focused button that goes gives the keyboard to the place it stood in, so the next Tab reaches what takes its place.
  const place = useRef<HTMLElement>(null);
  const isButtonFocused = useRef(false);
  const hasButton = button !== null;
  useLayoutEffect(() => {
    if (hasButton || !isButtonFocused.current) return;
    isButtonFocused.current = false;
    if (document.activeElement === document.body) place.current?.focus({ preventScroll: true });
  }, [hasButton]);

  // Its room is kept until the first answer, so what stands below does not move.
  if (!run.isAnswered) return <div aria-hidden data-testid="monitor-disk-pending" className={HEIGHT} />;
  if (!disk || !row) return null;

  const act = (pressed: DiskButton) => {
    if (pressed.kind === 'stop') void pressStop();
    else if (pressed.kind === 'cleanUp') cleanUp.press();
    else void pressClear(pressed.step);
  };
  const labelOf = (shown: DiskButton) => {
    if (shown.kind === 'clear') return <PairedLabel label={t('disk.clear')} other={t('disk.stop')} />;
    if (shown.kind === 'stop') return <PairedLabel label={t('disk.stop')} other={t('disk.clear')} />;
    return shown.kind === 'clearMore' ? t('disk.clearMore', { size: shown.sizeGb }) : cleanUp.label;
  };
  const isPrimary = button?.kind === 'clear' && button.isPrimary;
  const hint = button?.kind === 'cleanUp' ? cleanUp.hint : undefined;
  return (
    <section ref={place} tabIndex={-1} data-testid="monitor-disk" data-line={row.line.key} aria-label={t('resources.disk')} className="whitespace-nowrap text-body leading-body tabular-nums outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]">
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-8 gap-y-1 text-[color:var(--color-text-primary)]">
        <div ref={ref} className={cn('flex h-7 items-center gap-3', stands === 'panel' && 'w-full')}>
          {row.line.key === 'line' ? <ClearableMark /> : null}
          <span data-testid="monitor-disk-line" className={cn(stands === 'panel' && 'min-w-0 flex-1 truncate')}>{wordsOf(row.line)}</span>
          {button ? (
            <Button size="sm" variant={isPrimary ? 'primary' : 'ghost'} data-testid="monitor-disk-act" data-act={button.kind} title={hint} aria-description={hint} aria-describedby={note} busy={button.kind === 'stop' && button.isStopping}
              className={cn('flex-none', isPrimary ? 'h-7 rounded-card px-3' : SMALL_BUTTON_CLASS)}
              onFocus={() => { isButtonFocused.current = true; }} onBlur={() => { isButtonFocused.current = false; }}
              {...press(() => act(button))}>
              {labelOf(button)}
            </Button>
          ) : null}
        </div>
        {stands === 'page' && disk.rule && offersRule(disk, row) ? <DiskRuleRow rule={disk.rule} isRefused={run.isRuleRefused} /> : null}
      </div>
      <p id={note} data-testid="monitor-disk-note" className={cn('mt-0.5 min-h-4.5 text-label leading-label text-[color:var(--color-text-tertiary)]', row.line.key === 'line' && 'pl-4')}>{row.note ? t(`disk.note.${row.note}`) : null}</p>
      <LiveAnnouncer message={said} />
    </section>
  );
}
