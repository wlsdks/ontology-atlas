import { cn } from '@/shared/lib/cn';
import type { CertaintyStep } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { NotKnownMark, StepMark } from '@/widgets/organization-claim';

import type { TodayWords } from './today-words';

const STEPS: readonly CertaintyStep[] = ['firm', 'stated', 'thin', 'differ'];

/**
 * What the bars beside an answer mean, named once on the page where they stand: three, two and one
 * filled bars, the split mark of accounts that differ and the not-known stub, each with its word and
 * what earns it. One line per mark, in the form the Organization chart's legend takes.
 */
export function StepKey({ words, narrow = false }: {
  words: TodayWords;
  /** One mark per line, for the list's narrow column beside an open risk. */
  narrow?: boolean;
}) {
  const { t } = words;
  const rows = [
    ...STEPS.map((step) => ({ id: step, mark: <StepMark step={step} />, word: t(`steps.${step}`), meaning: t(`today.key.${step}`) })),
    { id: 'notKnown', mark: <NotKnownMark />, word: t('notKnown'), meaning: t('today.key.notKnown') },
  ];
  return (
    <section aria-labelledby="today-step-key" data-testid="today-step-key" className="flex min-w-0 flex-col gap-2 border-t border-[color:var(--color-divider)] pt-4">
      <h2 id="today-step-key" className="text-label leading-label font-[var(--font-weight-strong)] text-[color:var(--color-text-secondary)]">{t('today.key.label')}</h2>
      <ul className={cn('grid min-w-0 gap-x-6 gap-y-1.5', !narrow && '@[40rem]/today:grid-cols-2')}>
        {rows.map((row) => (
          <li key={row.id} className="flex min-w-0 items-center gap-2 text-label leading-label">
            <span aria-hidden className="flex w-3 flex-none justify-center">{row.mark}</span>
            <span className="flex-none text-[color:var(--color-text-secondary)]">{row.word}</span>
            <span className="min-w-0 text-[color:var(--color-text-tertiary)]">{row.meaning}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
