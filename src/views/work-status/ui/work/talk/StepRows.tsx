import { memo, useState, type ReactNode } from 'react';
import type { Components } from 'react-markdown';
import { useTranslations } from 'use-intl';

import { spelledOut, spelledOutInProse } from '@/features/agent-talk';
import { ChatMarkdown } from '@/shared/ui/chat-markdown/chat-markdown';
import { StateGlyph, useAge } from '@/widgets/work-monitor';

import type { Stop } from '../../../model/talk/line-of-work';
import { aboutStep, hasPassedSince, isRunAgain, type StepLine, type StepsOfKind, type StepsRow } from '../../../model/talk/talk-rows';
import { Figures } from './Figures';
import { RowFrame } from './RowFrame';
import { StepLines } from './StepLines';
import { signOf, StopSign, type Sign } from './StopSign';
import { TERMINAL_CLASS } from './talk-classes';
import type { TalkOf } from './use-agent-talk';
import { useShownCommand } from './use-shown-command';
import { useToolWord } from './use-tool-word';
import { useWorkWords } from './use-work-words';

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

type Stops = ReadonlyMap<string, Stop>;
const NO_STOPS: Stops = new Map();

/** What the steps of one row came to, where that could have gone another way. That a failure was mended is said only where the same command went through in this row. */
function useCame(): (steps: readonly StepLine[], stops: Stops) => { words: string; sign: Sign | null } | null {
  const t = useTranslations('workStatus.conversation');
  const wordsOf = useWorkWords();
  return (steps, stops) => {
    const checkOf = ({ id }: StepLine) => {
      const stop = stops.get(id);
      return stop?.is === 'check' ? stop : null;
    };
    const ofCheck = (stop: Stop) => ({ words: wordsOf({ is: 'stop', stop, at: 0 }), sign: signOf(stop) });
    const isFailed = (line: StepLine) => line.body.state === 'failed' || checkOf(line)?.outcome === 'failed';
    const failed = steps.filter(isFailed);
    const last = steps.findLast((line) => checkOf(line) !== null);
    if (failed.length === 0) return last ? ofCheck(checkOf(last)!) : null;
    const isMended = failed.every((line) => isRunAgain(line, steps.slice(steps.indexOf(line) + 1).filter((later) => !isFailed(later))));
    if (isMended) return { words: t('failedThenPassed', { count: failed.length }), sign: { is: 'passed', holds: last !== undefined && checkOf(last)!.outcome === 'passed' && checkOf(last)!.stillStands } };
    const only = failed.length === 1 ? checkOf(failed[0]!) : null;
    if (only) return ofCheck(only);
    return { words: steps.length === 1 ? t('failed') : t('failedCount', { count: failed.length }), sign: { is: 'failed', holds: failed.some((line) => checkOf(line)?.stillStands === true) } };
  };
}

/** What was done in the steps, and what came of it, in words and as it is drawn. */
function useOutcome(): (kinds: readonly StepsOfKind[], came: ReturnType<ReturnType<typeof useCame>>) => { words: string; drawn: ReactNode } {
  const t = useTranslations('workStatus.conversation');
  return (kinds, came) => {
    // Of what was only looked at, what was done most often says it best.
    const kind = kinds[0]?.act === 'changed' ? kinds[0] : kinds.reduce<StepsOfKind | undefined>((most, one) => (most === undefined || one.steps.length > most.steps.length ? one : most), undefined);
    if (kind === undefined) return { words: '', drawn: null };
    const did = kind.lines ? t('files', { count: kind.count }) : t(COUNTED[kind.act], { count: kind.count });
    const changes = kind.act === 'changed' ? <>{did}{kind.lines ? <Figures lines={kind.lines} /> : null}</> : null;
    if (came === null) return { words: did, drawn: changes ?? did };
    return { words: [changes ? did : '', came.words].filter(Boolean).join(', '), drawn: <>{changes}{came.sign ? <StopSign sign={came.sign} /> : null}<span>{came.words}</span></> };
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

interface StepRowProps {
  of: TalkOf;
  row: StepsRow;
  /** Of the turn, by step. */
  stops: Stops;
  doing: Doing;
  onPress: () => void;
}

const stopsIn = ({ row, stops }: StepRowProps): string => JSON.stringify(row.steps.map(({ id }) => stops.get(id) ?? null));
/** The stops are told anew with each word of the turn, and seldom other ones. */
const isSameRow = (before: StepRowProps, now: StepRowProps): boolean =>
  before.of === now.of && before.row === now.row && before.doing === now.doing && before.onPress === now.onPress && (before.stops === now.stops || stopsIn(before) === stopsIn(now));

/** One sentence of the agent and what it did after it. It opens to the lines of the terminal. */
export const StepRow = memo(function StepRow({ of, row: { said, kinds, steps, allowed }, stops, doing, onPress }: StepRowProps) {
  const ofScreen = useTranslations('workStatus.group');
  const ofTalk = useTranslations('workStatus.conversation');
  // What a person opened or closed stays so. Else what the agent is at stands open, and folds once it is over.
  const [pressed, setPressed] = useState<boolean | null>(null);
  // One step without a sentence is the row itself: open, it would only say its name twice.
  const saysMore = said !== null || steps.length > 1 || steps[0]?.body.returned === 'kept';
  const isOpen = steps.length > 0 && (pressed ?? (saysMore && doing !== null));
  const came = useCame()(steps, stops);
  const did = useOutcome()(kinds, came);
  // Beside a sentence or that it was allowed, that one command ran and went through tells nothing.
  const outcome = came === null && (said !== null || allowed.length > 0) && steps.length === 1 && kinds[0]?.act === 'ran' && steps[0]!.body.state === 'done' ? { words: '', drawn: null } : did;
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
      label={[said === null ? unsaid.shown : spelledOut(said), now ?? consent, now === null ? outcome.words : null].filter(Boolean).join(', ')}
      end={doing === null ? <>{consent === null ? null : <span>{consent}</span>}{outcome.drawn}</> : <>{doing === 'works' ? <StateGlyph glyph="works" /> : null}{doing === 'works' && Number.isFinite(since) ? <RunningAge key={since} sinceMs={since} /> : now}</>}
      isOpen={isOpen}
      onPress={steps.length === 0 ? undefined : () => { onPress(); setPressed(!isOpen); }}
    >
      <StepLines of={of} steps={steps} passedSince={hasPassedSince(kinds)} isAtWork={doing !== null && pressed === null} onPress={onPress} />
    </RowFrame>
  );
}, isSameRow);

/** The steps of one kind as a row of their own, where the agent says no words between them. */
export const KindRow = ({ of, kind, onPress }: { of: TalkOf; kind: StepsOfKind; onPress: () => void }) => (
  <StepRow of={of} row={{ kind: 'steps', id: kind.key, said: null, kinds: [kind], steps: kind.steps, allowed: [] }} stops={NO_STOPS} doing={null} onPress={onPress} />
);

