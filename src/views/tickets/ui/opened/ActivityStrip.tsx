import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import type { TicketFile } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { useVisibleClock } from '@/shared/lib/render-timing/use-visible-clock';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import { Tooltip } from '@/shared/ui';
import { TextPress } from '@/shared/ui/controls/text-press';

import { activitySays, type ActivitySays } from '../../model/activity/activity-says';
import { axisEndMs, laneOf, LANES, spanOf, stepsOnAxis } from '../../model/activity/activity-strip';
import { checkKindOf, commandOf, endedMs, isTest, outcomeOf, type Outcome } from '../../model/activity/check-outcome';
import type { StepOfTicket } from '../../model/steps-of-ticket';
import { WorksArc } from '../TicketMarks';

const AXIS_TICK_MS = 10_000;
const MARKS_MIN = [15, 10, 5] as const;
const LINES_AT_FIRST = 30;
/** A step that took less is not worth a number. */
const WORTH_SAYING_MS = 1_000;

const RULE = 'border-[color:var(--color-border-soft)]';
const SECONDARY = 'text-[color:var(--color-text-secondary)]';
const TERTIARY = 'text-[color:var(--color-text-tertiary)]';

// eslint-disable-next-line no-restricted-syntax -- a block may be 4px wide, where the smallest step of the ramp makes a pill of it
const CORNERS = 'rounded-[2px]';

const CHECK_INKS: Readonly<Record<Outcome, string>> = {
  passed: 'bg-[color:var(--color-status-success)]',
  failed: 'bg-[color:var(--color-status-danger)]',
  running: 'bg-[color:var(--color-indigo-accent)]',
  'not-known': 'bg-[color:var(--color-text-tertiary)]',
};
const OUTCOME_KEYS = { passed: 'passed', failed: 'failed', running: 'running', 'not-known': 'notKnown' } as const satisfies Record<Outcome, string>;
/** The key names an outcome that is not known only where there is one. */
const ALWAYS_IN_KEY: readonly Outcome[] = ['passed', 'failed', 'running'];

function inkOf(step: StepOfTicket): string {
  const lane = laneOf(step);
  if (lane === 'check') return CHECK_INKS[outcomeOf(step)];
  return lane === 'edit' ? 'bg-[color:var(--color-text-secondary)]' : 'bg-[color:var(--color-text-quaternary)]';
}

/** What a step is called, when it began and what became of it, all as of `nowMs`. */
function useStepWords(nowMs: number) {
  const t = useTranslations('tickets');
  const work = useTranslations('workStatus');
  const span = (fromMs: number, toMs: number) => {
    const { text } = stepAgeOf(fromMs, toMs, 'active');
    return work(text.key, text.values);
  };
  return {
    verb: (step: StepOfTicket) => {
      const kind = checkKindOf(step);
      return kind ? t(`checks.kind.${isTest(step) ? 'test' : kind}`) : t(`activity.lane.${laneOf(step)}`);
    },
    /** A file stands by its name alone: the word before it says what was done. */
    what: (step: StepOfTicket) => {
      const command = commandOf(step);
      const isFile = laneOf(step) === 'read' || laneOf(step) === 'edit';
      return isFile || step.step.tool === 'Bash' ? command || step.step.tool : `${step.step.tool} ${command}`.trim();
    },
    began: (step: StepOfTicket) => t('ago', { time: span(step.step.startedAtMs, nowMs) }),
    outcome: (step: StepOfTicket) => (laneOf(step) === 'check' || outcomeOf(step) !== 'not-known' ? t(`activity.outcome.${OUTCOME_KEYS[outcomeOf(step)]}`) : null),
    took: (step: StepOfTicket) => {
      const endMs = endedMs(step);
      return endMs === null || endMs - step.step.startedAtMs < WORTH_SAYING_MS ? null : span(step.step.startedAtMs, endMs);
    },
  };
}

function useSentence(says: ActivitySays): string {
  const t = useTranslations('tickets.activity.says');
  switch (says.kind) {
    case 'nothing': return t('nothing');
    case 'fails-again': return t('failsAgain', { count: says.count });
    case 'still': return t('still', { minutes: says.minutes });
    case 'first-test-runs': return t('firstTestRuns');
    case 'edited': return t('edited', { minutes: says.minutes, files: says.files });
    case 'last-test': {
      if (says.ended === 'passed') return t(says.runsAgain ? 'testPassedRunsAgain' : 'testPassed', { before: says.failedBefore });
      if (says.ended === 'failed') return t(says.runsAgain ? 'testFailedRunsAgain' : 'testFailed');
      return t(says.runsAgain ? 'testNotKnownRunsAgain' : 'testNotKnown');
    }
  }
}

type StepWords = ReturnType<typeof useStepWords>;

function Block({ step, endMs, words, isTabStop, onPoint, onPress, blockRef }: { step: StepOfTicket; endMs: number; words: StepWords; isTabStop: boolean; onPoint: (key: string | null) => void; onPress: () => void; blockRef: (element: HTMLButtonElement | null) => void }) {
  const { from, length } = spanOf(step, endMs);
  const about = [words.outcome(step), words.took(step), words.began(step)].filter(Boolean).join(', ');
  const what = words.what(step);
  return (
    <Tooltip
      description={null}
      delayMs={0}
      panelClassName="max-w-[36rem]"
      content={<><span className="block break-words font-mono text-code leading-code">{what}</span><span className={cn('block tabular-nums', SECONDARY)}>{about}</span></>}
    >
      <button
        ref={blockRef}
        type="button"
        data-step={step.key}
        data-outcome={laneOf(step) === 'check' ? outcomeOf(step) : undefined}
        aria-label={`${words.verb(step)}, ${what}, ${about}`}
        tabIndex={isTabStop ? 0 : -1}
        onPointerEnter={() => onPoint(step.key)}
        onPointerLeave={() => onPoint(null)}
        onFocus={() => onPoint(step.key)}
        onBlur={() => onPoint(null)}
        onClick={onPress}
        // A block at the end of the axis keeps its least width inside it.
        style={{ left: `min(${from * 100}%, 100% - 4px)`, width: `${length * 100}%` }}
        className={cn('motion-swap-in absolute top-3 h-5 min-w-1 outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]', CORNERS, inkOf(step))}
      />
    </Tooltip>
  );
}

/** Which block the keys go on from, and the way from one to the next in the order of time. `steps` come the newest first. */
function useBlockKeys(steps: readonly StepOfTicket[]) {
  const blocks = useRef(new Map<string, HTMLButtonElement>());
  const [last, setLast] = useState<string | null>(null);
  const tabStop = steps.some(({ key }) => key === last) ? last : (steps[0]?.key ?? null);
  const onKeyDown = (event: KeyboardEvent) => {
    const at = steps.findIndex(({ key }) => key === tabStop);
    const to = { ArrowLeft: at + 1, ArrowRight: at - 1, Home: steps.length - 1, End: 0 }[event.key];
    const next = to === undefined ? undefined : steps[to];
    if (!next) return;
    event.preventDefault();
    blocks.current.get(next.key)?.focus();
  };
  const refOf = (key: string) => (element: HTMLButtonElement | null) => {
    if (element) blocks.current.set(key, element);
    else blocks.current.delete(key);
  };
  return { tabStop, setLast, onKeyDown, refOf };
}

/** What the agent of a ticket did in the last quarter of an hour: what it comes to in a sentence, each step where it lies in time, and under it each by its command. `steps` come the newest first; `isRead`: they are all there. */
export function ActivityStrip({ steps: held, files, isRead }: { steps: readonly StepOfTicket[]; files: readonly TicketFile[]; isRead: boolean }) {
  const t = useTranslations('tickets.activity');
  const endMs = axisEndMs(held, useVisibleClock(AXIS_TICK_MS));
  const steps = stepsOnAxis(held, endMs);
  const words = useStepWords(endMs);
  const says = activitySays(steps, files, endMs);
  const sentence = useSentence(says);
  const [pointed, setPointed] = useState<string | null>(null);
  const [isWhole, setWhole] = useState(false);
  const { tabStop, setLast, onKeyDown, refOf } = useBlockKeys(steps);
  const point = useCallback((key: string | null) => {
    setPointed(key);
    if (key) setLast(key);
  }, [setLast]);
  const list = useRef<HTMLUListElement>(null);
  const [sought, setSought] = useState<{ key: string } | null>(null);
  useEffect(() => {
    if (sought) list.current?.querySelector(`[data-line="${CSS.escape(sought.key)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sought]);
  const seek = (key: string) => {
    if (steps.findIndex((step) => step.key === key) >= LINES_AT_FIRST) setWhole(true);
    setSought({ key });
  };
  const hidden = steps.length - LINES_AT_FIRST;
  const inKey = [...ALWAYS_IN_KEY, ...(steps.some((step) => laneOf(step) === 'check' && outcomeOf(step) === 'not-known') ? (['not-known'] as const) : [])];
  return (
    <div data-testid="ticket-activity" className="mt-6">
      <p data-says={isRead ? says.kind : undefined} className={cn('min-h-(--leading-title) text-title leading-title font-[var(--font-weight-emphasis)]', says.kind === 'fails-again' && 'text-[color:var(--color-status-warning)]')}>{isRead ? sentence : null}</p>
      <div className={cn('mb-3.5 mt-1.5 flex flex-wrap items-center gap-x-4 text-body leading-body', SECONDARY)}>
        <span className="mr-auto">{t('lately')}</span>
        {inKey.map((outcome) => <span key={outcome} className="flex items-center gap-1.5"><i aria-hidden className={cn('size-2.5', CORNERS, CHECK_INKS[outcome])} />{t(`outcome.${OUTCOME_KEYS[outcome]}`)}</span>)}
      </div>
      <div className="grid grid-cols-[minmax(4.75rem,max-content)_minmax(0,1fr)]" role="group" aria-label={t('strip')} onKeyDown={onKeyDown}>
        <div aria-hidden className={cn('relative col-start-2 h-6 text-label leading-label tabular-nums', TERTIARY)}><AxisMarks /></div>
        {LANES.map((lane) => (
          <div key={lane} data-lane={lane} className="col-span-full grid h-11 grid-cols-subgrid items-center">
            <span className={cn('pr-3 text-body leading-body', SECONDARY)}>{t(`lane.${lane}`)}</span>
            <div className={cn('relative h-full border-b', RULE)}>
              {steps.filter((step) => laneOf(step) === lane).map((step) => <Block key={step.key} step={step} endMs={endMs} words={words} isTabStop={step.key === tabStop} onPoint={point} onPress={() => seek(step.key)} blockRef={refOf(step.key)} />)}
            </div>
          </div>
        ))}
      </div>
      {steps.length > 0 ? (
        <ul ref={list} aria-label={t('steps')} data-testid="ticket-steps" className="mt-6 grid grid-cols-[minmax(4.75rem,max-content)_minmax(4.5rem,max-content)_minmax(0,1fr)_minmax(4.5rem,max-content)]">
          {(isWhole ? steps : steps.slice(0, LINES_AT_FIRST)).map((step) => (
            <li key={step.key} data-line={step.key} data-pointed={step.key === pointed || undefined} className={cn('col-span-full grid min-h-9 grid-cols-subgrid items-center border-t text-body leading-body data-pointed:bg-[color:var(--color-overlay-2)]', RULE)}>
              <span className={cn('whitespace-nowrap pr-3 tabular-nums', TERTIARY)}>{words.began(step)}</span>
              <span className={cn('whitespace-nowrap pr-3', SECONDARY)}>{words.verb(step)}</span>
              <code title={words.what(step)} className="truncate font-mono text-code leading-code [font-variant-ligatures:none]">{words.what(step)}</code>
              <span className={cn('flex justify-end pl-3 tabular-nums', SECONDARY)}><Took step={step} words={words} /></span>
            </li>
          ))}
        </ul>
      ) : null}
      {hidden > 0 ? <ShowRest hidden={hidden} isWhole={isWhole} onPress={() => setWhole(!isWhole)} /> : null}
    </div>
  );
}

function AxisMarks() {
  const t = useTranslations('tickets');
  const work = useTranslations('workStatus');
  return (
    <>
      {MARKS_MIN.map((minutes, index) => <span key={minutes} style={{ left: `${(index / MARKS_MIN.length) * 100}%` }} className={cn('absolute whitespace-nowrap', index > 0 && '-translate-x-1/2')}>{t('ago', { time: work('age.minutes', { minutes }) })}</span>)}
      <span className="absolute right-0">{t('activity.now')}</span>
    </>
  );
}

function Took({ step, words }: { step: StepOfTicket; words: StepWords }) {
  const outcome = outcomeOf(step);
  if (outcome === 'running') return <><WorksArc /><span className="sr-only">{words.outcome(step)}</span></>;
  return outcome === 'failed' ? <span className="text-[color:var(--color-danger-text)]">{words.outcome(step)}</span> : words.took(step);
}

function ShowRest({ hidden, isWhole, onPress }: { hidden: number; isWhole: boolean; onPress: () => void }) {
  const t = useTranslations('tickets');
  return <div className={cn('border-t pt-2.5', RULE)}><TextPress aria-expanded={isWhole} onClick={onPress}>{isWhole ? t('whyLess') : t('whyMore', { count: hidden })}</TextPress></div>;
}
