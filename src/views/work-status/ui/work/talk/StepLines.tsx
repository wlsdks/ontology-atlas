import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { spelledOut } from '@/features/agent-talk';
import { cn } from '@/shared/lib/cn';

import { aboutStep, actOf, cameTo, fileName, isRunAgain, type StepLine } from '../../../model/talk/talk-rows';
import { Figures } from './Figures';
import { StepOutput } from './StepOutput';
import { PRESSED_CLASS, TERMINAL_CLASS } from './talk-classes';
import type { TalkOf } from './use-agent-talk';
import { useShownCommand } from './use-shown-command';
import { useToolWord } from './use-tool-word';

/** More steps than this begin folded, with the last ones in sight. */
const MOST_LINES = 12;
/** Beside the words that go on, only what was done last. */
const MOST_AT_WORK = 4;
/** Files read one after another are one line, which names this many. */
const NAMED_FILES = 3;
/** A command this long is cut in its line, so opened it stands whole. */
const LONGEST_LINE = 72;

/** What the terminal did not say stands in the letters of the page. */
const OURS = 'font-sans text-body';
const DIM = 'text-[color:var(--terminal-bright-black)]';
/** The sign of the prompt, and what was done. What is not a command leaves that place empty, so all of it stands in one line. */
const COLUMNS_CLASS = 'grid grid-cols-[1ch_minmax(0,1fr)] gap-x-2.5';
const LINE_CLASS = cn(TERMINAL_CLASS, 'flex w-full items-baseline gap-3 text-left');
const PRESSED_LINE_CLASS = cn(LINE_CLASS, PRESSED_CLASS, '-mx-1.5 w-[calc(100%+0.75rem)] px-1.5 hover:bg-[color:var(--color-overlay-2)]');
/** At the right edge, under what the row says came of it all. */
const END_CLASS = cn('flex-none', OURS);

function StepItem({ of, line, isNamed, hasPassed, isOnly, isShown, onPress }: { of: TalkOf; line: StepLine; /** It says what was done, as another line of the row did something else. */ isNamed: boolean; /** The same command had failed before it. */ hasPassed: boolean; /** Its row says already what came of it. */ isOnly: boolean; isShown: boolean; onPress: () => void }) {
  const t = useTranslations('workStatus.conversation');
  const stopped = useTranslations('workStatus.startWork')('stopped');
  const { step, state, returned } = line.body;
  // It opens with its row to the end of what came back. A press goes on to all of it where there is more, and then closes it.
  const [pressed, setPressed] = useState<'whole' | 'closed' | null>(null);
  const [isMore, setIsMore] = useState(true);
  const act = actOf(step);
  const toolWord = useToolWord();
  const came = cameTo(state);
  const outcome = came === null ? (hasPassed ? t('passed') : '') : came === 'stopped' ? stopped : t(came);
  const about = act === 'used' ? (step.description ?? step.command ?? step.files.join(', ')) : aboutStep(step);
  const { shown, whole } = useShownCommand()(about);
  const name = act === 'used' ? spelledOut(toolWord(step.tool)) : isNamed && act !== 'ran' ? t(act) : '';
  const isWholeHere = shown === whole && !shown.includes('\n') && shown.length <= LONGEST_LINE && !step.isCut && (step.command === null || step.command === about);
  const hasMore = state !== 'runs' && (returned === 'kept' || step.isCut || (step.command !== null && (!isWholeHere || returned !== 'nothing')) || (act === 'changed' && returned !== 'let-go'));
  const shows = !hasMore || pressed === 'closed' ? null : (pressed ?? (isShown && returned === 'kept' ? 'end' : null));
  // One that still runs cannot be opened yet, so it stands whole.
  const parts = (
    <>
      <span title={whole} className={cn('min-w-0 flex-1', act === 'read' ? DIM : 'text-[color:var(--terminal-foreground)]', state === 'runs' ? 'line-clamp-3 wrap-anywhere' : 'truncate')}>{shown}</span>
      {isOnly && (outcome === '' || state === 'failed') ? null
        : outcome ? <span className={cn(END_CLASS, state === 'failed' ? 'text-[color:var(--terminal-red)]' : DIM)}>{outcome}</span>
        : act === 'changed' && step.changed ? <Figures lines={step.changed} />
        : name ? <span className={cn(END_CLASS, DIM)}>{name}</span> : null}
    </>
  );
  const label = [act === 'ran' ? t(act) : name, shown, outcome].filter(Boolean).join(', ');
  return (
    <div data-testid="talk-step" className={COLUMNS_CLASS}>
      <span aria-hidden className={cn(TERMINAL_CLASS, DIM)}>{act === 'ran' ? '$' : null}</span>
      {hasMore ? <button type="button" aria-expanded={shows !== null} aria-label={label} onClick={() => { onPress(); setPressed(shows === null || (shows === 'end' && isMore) ? 'whole' : 'closed'); }} className={PRESSED_LINE_CLASS}>{parts}</button> : <div className={LINE_CLASS}>{parts}</div>}
      {shows ? <div className="col-start-2 min-w-0"><StepOutput of={of} id={line.id} body={line.body} label={label} isCommandSaid={isWholeHere} isEndOnly={shows === 'end'} onMore={setIsMore} /></div> : null}
    </div>
  );
}

/** Files read one after another, as one line. It opens to each of them. */
function ReadLine({ steps, isNamed, onPress, children }: { steps: readonly StepLine[]; isNamed: boolean; onPress: () => void; children: ReactNode }) {
  const t = useTranslations('workStatus.conversation');
  const [isOpen, setIsOpen] = useState(false);
  const names = [...new Set(steps.flatMap(({ body }) => body.step.files.map(fileName)))];
  const shown = spelledOut(names.slice(0, NAMED_FILES).join(', '));
  const more = names.length > NAMED_FILES ? t('andMore', { count: names.length - NAMED_FILES }) : '';
  return (
    <div data-testid="talk-reads" className="grid gap-1">
      <div className={COLUMNS_CLASS}>
        <button type="button" aria-expanded={isOpen} aria-label={[t('read'), shown, more].filter(Boolean).join(', ')} onClick={() => { onPress(); setIsOpen(!isOpen); }} className={cn(PRESSED_LINE_CLASS, 'col-start-2', DIM)}>
          <span className="flex min-w-0 flex-1 items-baseline gap-2.5"><span className="min-w-0 truncate">{shown}</span>{more ? <span className={END_CLASS}>{more}</span> : null}</span>
          {isNamed ? <span className={END_CLASS}>{t('read')}</span> : null}
        </button>
      </div>
      {isOpen ? children : null}
    </div>
  );
}

/** Steps as lines: files read one after another are one. */
function linesOf(steps: readonly StepLine[]): StepLine[][] {
  const lines: StepLine[][] = [];
  const isRead = ({ body }: StepLine) => actOf(body.step) === 'read' && body.state === 'done' && body.step.files.length > 0;
  for (const step of steps) {
    const last = lines.at(-1);
    if (last && isRead(step) && isRead(last[0]!)) last.push(step);
    else lines.push([step]);
  }
  return lines;
}

/** What was done after one sentence, in its order, as the terminal shows it. The end of one output stands open, that of the last command that gave one, and none of a failure that is over. */
export function StepLines({ of, steps, passedSince, isAtWork, onPress }: { of: TalkOf; steps: readonly StepLine[]; /** What failed went through later. */ passedSince: boolean; isAtWork: boolean; onPress: () => void }) {
  const t = useTranslations('workStatus.conversation');
  const [isWhole, setIsWhole] = useState(false);
  const lines = linesOf(steps);
  const most = isAtWork ? MOST_AT_WORK : MOST_LINES;
  const shown = isWhole || lines.length <= most ? lines : lines.slice(1 - most);
  const left = steps.length - shown.flat().length;
  const isNamed = new Set(steps.map(({ body }) => actOf(body.step))).size > 1;
  const told = isAtWork ? undefined : steps.findLast(({ body }) => body.returned === 'kept' && actOf(body.step) === 'ran');
  const isOver = passedSince && told?.body.state === 'failed';
  const hasPassed = (line: StepLine) => line.body.state === 'done' && steps.slice(0, steps.indexOf(line)).some((before) => before.body.state === 'failed' && isRunAgain(before, [line]));
  const itemOf = (line: StepLine, isAlone = true) => <StepItem key={line.id} of={of} line={line} isNamed={isAlone && isNamed} hasPassed={hasPassed(line)} isOnly={!isAtWork && steps.length === 1} isShown={line === told && !isOver} onPress={onPress} />;
  return (
    <div className="grid gap-1">
      {left > 0 ? <button type="button" data-testid="talk-steps-before" onClick={() => { onPress(); setIsWhole(true); }} className={cn(OURS, PRESSED_CLASS, DIM, '-mx-1.5 w-fit px-1.5 leading-body hover:text-[color:var(--terminal-foreground)]')}>{t('before', { count: left })}</button> : null}
      {shown.map((line) => (line.length === 1 ? itemOf(line[0]!) : <ReadLine key={line[0]!.id} steps={line} isNamed={isNamed} onPress={onPress}>{line.map((step) => itemOf(step, false))}</ReadLine>))}
    </div>
  );
}
