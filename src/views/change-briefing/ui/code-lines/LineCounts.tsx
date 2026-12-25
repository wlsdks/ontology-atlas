import { useTranslations } from 'use-intl';
import type { ChangedLines } from '@/shared/contract/git-history';

/** How many lines a file gained and lost; nothing where they were not counted. */
export function LineCounts({ lines }: { lines: ChangedLines | null }) {
  const t = useTranslations('changeBriefing.lastWork');
  if (lines === null) return null;
  return <>
    <span aria-hidden className="grid flex-none grid-cols-[2.75rem_2.75rem] text-right font-mono text-label tabular-nums text-[color:var(--color-text-secondary)]">
      <span>+{lines.added}</span><span>-{lines.removed}</span>
    </span>
    <span className="sr-only">{t('lineCounts', { added: lines.added, removed: lines.removed })}</span>
  </>;
}
