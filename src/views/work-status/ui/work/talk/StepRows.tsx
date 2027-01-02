import { memo, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { Components } from 'react-markdown';
import { useTranslations } from 'use-intl';

import { spelledOut, spelledOutInProse } from '@/features/agent-talk';
import { ChatMarkdown } from '@/shared/ui/chat-markdown/chat-markdown';
import { StateGlyph, useAge } from '@/widgets/work-monitor';

import { aboutStep, failuresOf, type StepLine, type StepsOfKind, type StepsRow } from '../../../model/talk/talk-rows';
import { Figures } from './Figures';
import { RowFrame } from './RowFrame';
import { StepLines } from './StepLines';
import { TERMINAL_CLASS } from './talk-classes';
import type { TalkOf } from './use-agent-talk';
import { useShownCommand } from './use-shown-command';
import { useToolWord } from './use-tool-word';

const COUNTED = { changed: 'changedFiles', ran: 'ranCommands', read: 'readFiles', used: 'usedTools' } as const;

/** What the agent does in the row right now: it is at work on it, or waits for the person. */
export type Doing = 'works' | 'waits' | null;

export function RunningAge({ sinceMs }: { sinceMs: number }) {
  const t = useTranslations('workStatus.age');
  const [nowMs] = useState(() => Date.now());
  return <span data-testid="talk-age">{t('for', { age: useAge(sinceMs, nowMs).words })}</span>;
}

/** A sentence stands inside a button, so it holds text and code and no block. */
const IN_ONE_LINE: Components = {
  p: ({ children }) => <>{children}</>,
  code: ({ children }) => <code className="rounded-micro bg-[color:var(--color-overlay-2)] px-1 py-0.5 font-mono text-code [font-variant-ligatures:none]">{children}</code>,
  strong: ({ children }) => <strong className="font-[var(--font-weight-emphasis)]">{children}</strong>,
  a: ({ children }) => <>{children}</>,
  img: ({ alt }) => <>{alt}</>,
};

const startOf = ({ body }: StepLine): number => (body.startedAt === null ? Infinity : Date.parse(body.startedAt));

/** What came of the steps, in words and as it is drawn. Of several kinds the one that weighs most: what failed, then what changed. */
function useOutcome(): (kinds: readonly StepsOfKind[], isLast: boolean) => { words: string; drawn: ReactNode } {
  const t = useTranslations('workStatus.conversation');
  return (kinds, isLast) => {
    // Of what was only looked at, what was done most often says it best.
    const kind = kinds[0]?.act === 'changed' ? kinds[0] : kinds.reduce<StepsOfKind | undefined>((most, one) => (most === undefined || one.steps.length > most.steps.length ? one : most), undefined);
    if (kind === undefined) return { words: '', drawn: null };
    const { failed, passedSince } = failuresOf(kinds);
    const isOne = kinds.length === 1 && kind.steps.length === 1;
    const became = failed === 0 ? '' : passedSince ? t('failedThenPassed', { count: failed }) : isOne ? t('failed') : t('failedCount', { count: failed });
    const did = kind.lines ? t('files', { count: kind.count }) : t(COUNTED[kind.act], { count: kind.count });
    const changes = kind.act === 'changed' ? <>{did}{kind.lines ? <Figures lines={kind.lines} /> : null}</> : null;
    if (became === '') return { words: did, drawn: changes ?? did };
    return {
      words: [kind.act === 'changed' ? did : '', became].filter(Boolean).join(', '),
      drawn: (
        <>
          {changes}
          {passedSince ? <StateGlyph glyph="done" /> : <X aria-hidden size={14} strokeWidth={2.5} className={isLast ? 'flex-none text-[color:var(--color-danger-text)]' : 'flex-none text-[color:var(--color-text-tertiary)]'} />}
          <span className={isLast && !passedSince ? 'text-[color:var(--color-text-primary)]' : undefined}>{became}</span>
        </>
      ),
    };
  };
}

/** Where the agent said no sentence: what its steps say they are for, or what they were about. */
function useUnsaid(): (steps: readonly StepLine[], kinds: readonly StepsOfKind[]) => { shown: string; whole: string; isProse: boolean } {
  const t = useTranslations('workStatus.conversation');
  const shownOf = useShownCommand();
  const toolWord = useToolWord();
  return (steps, kinds) => {
    const kind = kinds[0];
    const andMore = (count: number) => (count > 0 ? ` ${t('andMore', { count })}` : '');
    // What was changed is named by its files. Of the rest the agent wrote down what each was for.
    const described = kind?.act === 'changed' ? undefined : steps.findLast(({ body }) => body.step.description)?.body.step.description;
    if (described) {
      const words = spelledOut(described) + andMore(steps.length - 1);
      return { shown: words, whole: words, isProse: true };
    }
    const last = steps.at(-1);
    const { shown, whole } = shownOf(kind ? (kind.act === 'used' ? kind.names.map(toolWord) : kind.names).join(', ') : last ? aboutStep(last.body.step) : '');
    const more = andMore(kind?.more ?? 0);
    return { shown: shown + more, whole: whole + more, isProse: false };
  };
}

/** One sentence of the agent and what it did after it. It opens to the lines of the terminal. */
export const StepRow = memo(function StepRow({ of, row: { said, kinds, steps, allowed }, doing, isLast, onPress }: { of: TalkOf; row: StepsRow; doing: Doing; /** Nothing was said or done after it. */ isLast: boolean; onPress: () => void }) {
  const ofScreen = useTranslations('workStatus.group');
  const ofTalk = useTranslations('workStatus.conversation');
  // What a person opened or closed stays so. Else what the agent is at stands open, and folds once it is over.
  const [pressed, setPressed] = useState<boolean | null>(null);
  // One step without a sentence is the row itself: open, it would only say its name twice.
  const saysMore = said !== null || steps.length > 1 || steps[0]?.body.returned === 'kept';
  const isOpen = steps.length > 0 && (pressed ?? (saysMore && doing !== null));
  const came = useOutcome()(kinds, isLast);
  // Beside a sentence or that it was allowed, that one command ran and went through tells nothing.
  const outcome = (said !== null || allowed.length > 0) && steps.length === 1 && kinds[0]?.act === 'ran' && steps[0]!.body.state === 'done' ? { words: '', drawn: null } : came;
  const consent = allowed.length > 0 ? ofTalk('allowed') : null;
  const unsaid = useUnsaid()(steps, kinds);
  const running = steps.filter(({ body }) => body.state === 'runs');
  const since = running.reduce((least, line) => Math.min(least, startOf(line)), Infinity);
  const now = doing === null ? null : ofScreen(doing === 'waits' ? 'needsYou' : 'working');
  return (
    <RowFrame
      testId="talk-steps"
      title={said === null ? <span className={unsaid.isProse ? undefined : `${TERMINAL_CLASS} block truncate`}>{unsaid.shown}</span> : <ChatMarkdown text={spelledOutInProse(said)} components={IN_ONE_LINE} />}
      hint={said === null && unsaid.whole !== unsaid.shown ? unsaid.whole : undefined}
      label={[said === null ? unsaid.shown : spelledOut(said), now ?? outcome.words, now === null ? consent : null].filter(Boolean).join(', ')}
      end={doing === null ? <>{consent === null ? null : <span>{consent}</span>}{outcome.drawn}</> : <>{doing === 'works' ? <StateGlyph glyph="works" /> : null}{doing === 'works' && Number.isFinite(since) ? <RunningAge key={since} sinceMs={since} /> : now}</>}
      isOpen={isOpen}
      onPress={steps.length === 0 ? undefined : () => { onPress(); setPressed(!isOpen); }}
    >
      <StepLines of={of} steps={steps} passedSince={failuresOf(kinds).passedSince} isAtWork={doing !== null && pressed === null} onPress={onPress} />
    </RowFrame>
  );
});

/** The steps of one kind as a row of their own, where the agent says no words between them. */
export const KindRow = ({ of, kind, onPress }: { of: TalkOf; kind: StepsOfKind; onPress: () => void }) => (
  <StepRow of={of} row={{ kind: 'steps', id: kind.key, said: null, kinds: [kind], steps: kind.steps, allowed: [] }} doing={null} isLast={false} onPress={onPress} />
);

