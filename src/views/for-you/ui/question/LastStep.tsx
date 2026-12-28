import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { AnswerTurn } from '@/widgets/agent-talk-panel';

import { TERTIARY } from '../stage-parts';

function useStepWords() {
  const t = useTranslations('agentTalk');
  return ({ kind, text }: AnswerTurn['steps'][number]['label']) =>
    kind === 'known' ? t(`tool.${text}` as Parameters<typeof t>[0]) : kind === 'kind' ? t(`toolKind.${text}` as Parameters<typeof t>[0]) : text;
}

/** A path as its file's name; a command or a name stays whole. */
const shortFile = (file: string | null) => (file && !/\s/.test(file) ? file.split('/').at(-1) : file);

/** The last step alone, on one line: enough to see the turn move, never a log. */
export function LastStep({ steps }: { steps: AnswerTurn['steps'] }) {
  const words = useStepWords();
  const step = steps.at(-1);
  return (
    <p data-testid="for-you-step" className={cn('h-5 truncate font-mono text-code leading-body', TERTIARY)} title={step?.file ?? undefined}>
      {step ? [words(step.label), shortFile(step.file)].filter(Boolean).join(' ') : null}
    </p>
  );
}
