import type { ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { CleanupPlan } from '@/shared/contract/work-status';
import { MiddleCut } from '@/shared/ui/middle-cut-name/middle-cut-name';
import { basesOf, useReasonText } from '@/widgets/work-monitor';

import type { StayLine } from '../../model/clean-up-rows';
import type { RowStanding } from '../../model/clean-up-turns';

const LINE = 'flex min-w-0 items-center';
const KEEP_OF_PATH = 14;

/** Under a name: what happens to it now, else why it stays. `detail` is the long form of what `says` tells. */
export function SecondLine({ line, says = null, detail, plan }: { line: StayLine | null; says?: RowStanding['says']; detail?: string; plan: CleanupPlan | null }) {
  const t = useTranslations('thisComputer.cleanUp');
  const cleanup = useTranslations('workStatus.cleanup.row');
  const reasonText = useReasonText(plan);
  const text = (words: string, title: string, mark?: ReactNode) => <p className={`${LINE} gap-1.5`} title={title}>{mark}<span className="truncate">{words}</span></p>;
  if (says === 'failed') return text(t('failed'), detail ?? t('failed'), <TriangleAlert aria-hidden className="size-3.5 flex-none text-[color:var(--color-status-warning)]" />);
  if (says === 'removing' || says === 'clearing' || says === 'puttingBack') {
    const words = says === 'puttingBack' ? cleanup('puttingBack') : t(says);
    return <p className={`${LINE} text-[color:var(--color-text-primary)]`}>{words}</p>;
  }
  if (says === 'putBack') return text(t('why.putBack'), detail ?? t('why.putBack'));
  if (says === 'branchLeft') return text(t('branchLeft'), detail ?? t('branchLeft'));
  if (line === null) return null;
  if (line.kind === 'server') return text(t('server'), t('server'));
  if (line.kind === 'unused') {
    if (line.branch === null) return text(t('unused'), t('unused'));
    return (
      <p className={`${LINE} gap-1.5`} title={line.branch}>
        <span className="flex-none">{t('unused')}</span>
        <span aria-hidden>·</span>
        <span className="flex min-w-0 font-mono text-label leading-body"><MiddleCut name={line.branch} keepEnd={KEEP_OF_PATH} /></span>
      </p>
    );
  }
  if (line.kind === 'word') {
    const words = t(`why.${line.word}`, { base: basesOf(plan).base });
    return text(words, detail ?? (line.reason ? reasonText(line.reason) : words));
  }
  return <p className={`${LINE} font-mono text-label leading-body`} title={line.branch}><MiddleCut name={line.branch} keepEnd={KEEP_OF_PATH} /></p>;
}
