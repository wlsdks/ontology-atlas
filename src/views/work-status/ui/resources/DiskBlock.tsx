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
import { diskNow, markSaid, pressClear, pressStop, useDiskRun, type DiskRun } from './disk-run';
import { EMPTY_GROUND } from './resource-form';
import { SMALL_BUTTON_CLASS } from './small-button';

const FREE_INK: Record<DiskFigures['tone'], string> = {
  plain: 'text-[color:var(--color-text-primary)]',
  low: 'text-[color:var(--color-status-warning)]',
  full: 'text-[color:var(--workshop-act-text)]',
};

/** How many merged worktrees can go; none where the cleanup is not offered. */
function useMergedCount({ worktrees, activity, sessions }: Monitor): number {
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

/** How full the disk is, what of it is build output that can go, and the press that clears it. */
export function DiskBlock({ monitor }: { monitor: Monitor }) {
  const t = useTranslations('workStatus');
  const { root, visible, nowMs, baseBranch } = monitor;
  const run = useDiskRun(root, visible);
  const merged = useMergedCount(monitor);
  const cleanUp = useCleanupPress(root, baseBranch, t('disk.cleanUp', { count: merged }));
  const disk = diskNow(run);
  const row = disk && diskRowOf(disk, merged > 0 || cleanUp.isHiddenRun, nowMs);
  const wordsOf = useLineWords(nowMs);
  const said = useSaid(run, row?.line, row ? wordsOf(row.line) : '');
  const button = row?.button ?? null;
  const { ref, press } = useAnswerGuard(button === null ? '' : 'step' in button ? `${button.kind}:${button.step}` : button.kind);
  const note = useId();

  // A focused button that goes gives the keyboard to the heading, so the next Tab reaches what takes its place.
  const heading = useRef<HTMLHeadingElement>(null);
  const isButtonFocused = useRef(false);
  const hasButton = button !== null;
  useLayoutEffect(() => {
    if (hasButton || !isButtonFocused.current) return;
    isButtonFocused.current = false;
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, [hasButton]);

  // Its room is kept until the first answer, so what stands below does not move.
  if (!run.isAnswered) return <div aria-hidden data-testid="monitor-disk-pending" className="h-41.25" />;
  if (!disk || !row) return null;

  const figures = diskFiguresOf(disk);
  const title = t('disk.heading', { total: figures.totalGb });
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
    <section data-testid="monitor-disk" data-line={row.line.key} aria-label={title} className="pt-3.5 text-body leading-body whitespace-nowrap tabular-nums">
      <div className="flex items-baseline justify-between gap-4">
        <h2 ref={heading} tabIndex={-1} className="flex-none text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]">{title}</h2>
        <span data-testid="monitor-disk-free" data-tone={figures.tone} className={cn('text-title leading-body-lg font-[var(--font-weight-emphasis)]', FREE_INK[figures.tone])}>
          <span className="mr-2 text-body leading-body-lg font-normal text-[color:var(--color-text-secondary)]">{t('resources.free')}</span>
          {t.rich('computer.rowMemory', { gb: figures.freeGb, value: chunks => chunks, unit: chunks => chunks })}
        </span>
      </div>
      <div aria-hidden className="relative mt-2 h-7 overflow-hidden rounded-card" style={{ background: EMPTY_GROUND }}>
        <div data-testid="monitor-disk-used" className={cn('absolute inset-0 origin-left bg-[color:var(--work-unheld-body)]', run.hasFreed && 'transition-transform duration-[var(--motion-settle)] ease-[var(--motion-ease)] motion-reduce:transition-none')} style={{ transform: `scaleX(${figures.usedShare})` }} />
      </div>
      <div ref={ref} className="mt-2 flex h-7 items-center justify-between gap-4 text-[color:var(--color-text-primary)]">
        <span data-testid="monitor-disk-line">{wordsOf(row.line)}</span>
        {button ? (
          <Button size="sm" variant={isPrimary ? 'primary' : 'ghost'} data-testid="monitor-disk-act" data-act={button.kind} title={hint} aria-description={hint} aria-describedby={note} busy={button.kind === 'stop' && button.isStopping}
            className={cn('flex-none', isPrimary ? 'h-7 rounded-card px-3' : SMALL_BUTTON_CLASS)}
            onFocus={() => { isButtonFocused.current = true; }} onBlur={() => { isButtonFocused.current = false; }}
            {...press(() => act(button))}>
            {labelOf(button)}
          </Button>
        ) : null}
      </div>
      {row.note ? <p id={note} data-testid="monitor-disk-note" className="text-[color:var(--color-text-tertiary)]">{t(`disk.note.${row.note}`)}</p> : null}
      {disk.rule && offersRule(disk, row) ? <DiskRuleRow rule={disk.rule} isRefused={run.isRuleRefused} /> : null}
      <LiveAnnouncer message={said} />
    </section>
  );
}
