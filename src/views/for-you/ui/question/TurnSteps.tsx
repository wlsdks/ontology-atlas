import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { elapsedParts } from '@/shared/lib/agent-activity/elapsed';
import { DrawnCheck } from '@/shared/motion/status-glyphs/DrawnCheck';
import { WorkGlyph } from '@/shared/motion/status-glyphs/WorkGlyph';
import type { AnswerTurn } from '@/widgets/agent-talk-panel';

import { MONO, PRIMARY, SECONDARY, TERTIARY } from '../stage-parts';

/** The steps a running turn shows: enough to see it move, never a log. */
const STEPS_SHOWN = 4;

function useStepWords() {
  const t = useTranslations('agentTalk');
  return ({ kind, text }: AnswerTurn['steps'][number]['label']) =>
    kind === 'known' ? t(`tool.${text}` as Parameters<typeof t>[0]) : kind === 'kind' ? t(`toolKind.${text}` as Parameters<typeof t>[0]) : text;
}

function useElapsedWords() {
  const t = useTranslations('agentTalk');
  return (ms: number) => {
    const { hours, minutes, seconds } = elapsedParts(ms);
    if (hours > 0) return t('elapsedHours', { hours, minutes });
    return minutes > 0 ? t('elapsedMinutes', { minutes, seconds }) : t('elapsedSeconds', { seconds });
  };
}

/** A path as its file's name; a command or a name stays whole. */
const shortFile = (file: string | null) => (file && !/\s/.test(file) ? file.split('/').at(-1) : file);

/** What the agent did last and does now: the act, the file or command, and how long each took. */
export function TurnSteps({ steps }: { steps: AnswerTurn['steps'] }) {
  const words = useStepWords();
  const elapsed = useElapsedWords();
  if (steps.length === 0) return null;
  return (
    <ul data-testid="for-you-steps" className="grid grid-cols-[1rem_minmax(3.75rem,max-content)_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 text-body leading-body">
      {steps.slice(-STEPS_SHOWN).map((step) => {
        const now = step.endedAt === null;
        return (
          <li key={step.id} data-testid="for-you-step" data-now={now || undefined} className="col-span-full grid grid-cols-subgrid items-center transition-opacity duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none starting:opacity-0">
            <span className={cn('grid place-items-center', TERTIARY)}>{now ? <WorkGlyph phase="running" inControl /> : <DrawnCheck size={14} drawn={false} />}</span>
            <span className={cn('max-w-44 truncate', now ? PRIMARY : TERTIARY)}>{words(step.label)}</span>
            <span title={step.file ?? undefined} className={cn(MONO, 'truncate', now ? PRIMARY : SECONDARY)}>{shortFile(step.file)}</span>
            <span className={cn('text-label leading-label tabular-nums', TERTIARY)}>
              {step.endedAt !== null && step.endedAt - step.at >= 1_000 ? elapsed(step.endedAt - step.at) : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
