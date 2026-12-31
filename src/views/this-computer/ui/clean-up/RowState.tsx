import { motion } from 'framer-motion';
import { useTranslations } from 'use-intl';

import type { CleanupPlan } from '@/shared/contract/work-status';
import { cn } from '@/shared/lib/cn';
import { MOTION } from '@/shared/motion/tokens';
import { basesOf, useReasonText } from '@/widgets/work-monitor';

import type { StayLine } from '../../model/clean-up-rows';
import type { RowStanding } from '../../model/clean-up-turns';

/** How a row stands now, and why. */
export interface RowNow {
  standing: RowStanding;
  line: StayLine | null;
  /** The long form of what `standing` says. */
  detail?: string;
}

const PLAIN = 'text-[color:var(--color-text-tertiary)]';

/** Beside a name: what happens to it now, else why it goes or stays. */
export function RowState({ now: { standing, line, detail }, isRemoved, plan, isWaiting = false, comesWithList = false }: { now: RowNow; /** It went whole. */ isRemoved: boolean; plan: CleanupPlan | null; /** Its words are on their way. */ isWaiting?: boolean; /** Its list brightens as a whole, so it has no fade of its own. */ comesWithList?: boolean }) {
  const t = useTranslations('thisComputer.cleanUp');
  const cleanup = useTranslations('workStatus.cleanup.row');
  const reasonText = useReasonText(plan);
  const { says } = standing;
  const { base } = basesOf(plan);

  function told(): { words: string; title?: string; ink?: string } | null {
    if (says === 'failed') return { words: t(isRemoved ? 'failed' : 'notCleared'), title: detail, ink: 'text-[color:var(--color-danger-text-strong)]' };
    if (says === 'notYet') return { words: t(isRemoved ? 'notYetRemoved' : 'notYetCleared') };
    if (says === 'partly' || says === 'changed') return { words: t(`says.${says}`), title: detail };
    if (says === 'removing' || says === 'clearing') return { words: t(says), ink: 'text-[color:var(--color-text-primary)]' };
    if (says === 'puttingBack') return { words: cleanup('puttingBack'), ink: 'text-[color:var(--color-text-primary)]' };
    if (says === 'putBack') return { words: t('why.putBack'), title: detail };
    if (says === 'branchLeft') return { words: t('branchLeft'), title: detail };
    if (standing.isGone && says === null) return { words: t(isRemoved ? 'removed' : 'cleared') };
    if (line === null) return null;
    if (line.kind === 'inBase') return { words: t('inBase', { base }) };
    if (line.kind === 'server') return { words: t('server') };
    return { words: t(`why.${line.word}`, { base }), title: detail ?? (line.reason ? reasonText(line.reason) : undefined) };
  }
  const say = told();
  // Holds the line, so that the name over it stands still as the words come.
  if (say === null) return isWaiting ? <span className="text-body leading-body">{'\u00a0'}</span> : null;
  return <motion.span initial={comesWithList ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={MOTION.base} title={say.title ?? say.words} className={cn('min-w-0 truncate text-body leading-body', say.ink ?? PLAIN)}>{say.words}</motion.span>;
}
