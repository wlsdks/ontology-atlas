import { useTranslations } from 'use-intl';
import type { ComputerVerdict as Verdict } from '@/shared/lib/work-status/signals/computer-verdict';
import { StateDot, type StateTone } from '@/shared/ui/measure';

const VERDICT_TONE: Readonly<Record<Verdict, StateTone>> = {
  first: 'fine',
  calm: 'fine',
  busy: 'watch',
  over: 'act',
  unread: 'fine',
};

/** The verdict word beside the computer's name, with its dot; amber watches, red acts. */
export function ComputerVerdict({ verdict }: { verdict: Verdict }) {
  const t = useTranslations('workStatus.computer.verdict');
  const tone = VERDICT_TONE[verdict];
  return (
    <StateDot tone={tone} className={tone === 'fine' ? 'text-[color:var(--color-text-primary)]' : undefined}>
      <span data-testid="workshop-computer-verdict" data-verdict={verdict}>{t(verdict)}</span>
    </StateDot>
  );
}
