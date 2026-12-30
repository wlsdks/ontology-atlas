import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { spelledOut } from '@/features/agent-talk';
import { cn } from '@/shared/lib/cn';

import { aboutStep, actOf, cameTo, fileName, type StepLine } from '../../../model/talk/talk-rows';
import { Figures } from './Figures';
import { StepOutput } from './StepOutput';
import { PRESSED_CLASS, TERMINAL_CLASS } from './talk-classes';
import type { TalkOf } from './use-agent-talk';
import { useShownCommand } from './use-shown-command';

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
/** What was done, as wide as the longest word for it in this row, and what it was done to. */
const COLUMNS_CLASS = 'grid grid-cols-[auto_minmax(0,1fr)] gap-y-1';
const LINE_CLASS = cn(TERMINAL_CLASS, 'col-span-2 grid grid-cols-subgrid items-baseline text-left');
const PRESSED_LINE_CLASS = cn(LINE_CLASS, PRESSED_CLASS, '-mx-1.5 px-1.5 hover:bg-[color:var(--color-overlay-2)]');
const REST_CLASS = 'col-start-2 flex min-w-0 items-baseline gap-2.5';

const Name = ({ isOurs, children }: { isOurs: boolean; children: string }) => <span className={cn('pr-2.5', isOurs && OURS, DIM)}>{children}</span>;

function StepItem({ of, line, isNamed, isOnly, isShown, onPress }: { of: TalkOf; line: StepLine; /** It says what was done, as another line of the row did something else. */ isNamed: boolean; /** Its row says already what came of it. */ isOnly: boolean; isShown: boolean; onPress: () => void }) {
  const t = useTranslations('workStatus.conversation');
  const stopped = useTranslations('workStatus.startWork')('stopped');
  const { step, state, returned } = line.body;
  // It opens with its row to the end of what came back. A press goes on to all of it where there is more, and then closes it.
  const [pressed, setPressed] = useState<'whole' | 'closed' | null>(null);
  const [isMore, setIsMore] = useState(true);
  const act = actOf(step);
  const came = cameTo(state);
  const outcome = came === null ? '' : came === 'stopped' ? stopped : t(came);
  const about = act === 'used' ? (step.description ?? step.command ?? step.files.join(', ')) : aboutStep(step);
  const { shown, whole } = useShownCommand()(about);
  const name = act === 'used' ? spelledOut(step.tool) : act === 'ran' ? '$' : isNamed ? t(act) : '';
  const isWholeHere = shown === whole && !shown.includes('\n') && shown.length <= LONGEST_LINE && !step.isCut;
  const hasMore = state !== 'runs' && (returned === 'kept' || step.isCut || (step.command !== null && (!isWholeHere || returned !== 'nothing')) || (act === 'changed' && returned !== 'let-go'));
  const shows = !hasMore || pressed === 'closed' ? null : (pressed ?? (isShown && returned === 'kept' ? 'end' : null));
  // One that still runs cannot be opened yet, so it stands whole.
  const parts = (
    <>
      {name ? <Name isOurs={act !== 'ran'}>{name}</Name> : null}
      <span className={REST_CLASS}>
        <span title={whole} className={cn('min-w-0 flex-1', act === 'read' ? DIM : 'text-[color:var(--terminal-foreground)]', state === 'runs' ? 'line-clamp-3 wrap-anywhere' : 'truncate')}>{shown.split('\n', 1)[0]}</span>
        {act === 'changed' && step.changed && !outcome && !isOnly ? <Figures lines={step.changed} /> : null}
        {outcome && !isOnly ? <span className={cn('flex-none', OURS, state === 'failed' ? 'text-[color:var(--terminal-red)]' : DIM)}>{outcome}</span> : null}
      </span>
    </>
  );
  if (!hasMore) return <div data-testid="talk-step" className={LINE_CLASS}>{parts}</div>;
  const label = [act === 'ran' ? t(act) : name, shown, outcome].filter(Boolean).join(', ');
  return (
    <div data-testid="talk-step" className="contents">
      <button type="button" aria-expanded={shows !== null} aria-label={label} onClick={() => { onPress(); setPressed(shows === null || (shows === 'end' && isMore) ? 'whole' : 'closed'); }} className={PRESSED_LINE_CLASS}>{parts}</button>
      {shows ? <div className="col-start-2 -mt-1 min-w-0"><StepOutput of={of} id={line.id} body={line.body} label={label} isCommandSaid={isWholeHere} isEndOnly={shows === 'end'} onMore={setIsMore} /></div> : null}
    </div>
  );
}

/** Files read one after another, as one line. It opens to each of them. */
function ReadLine({ steps, onPress, children }: { steps: readonly StepLine[]; onPress: () => void; children: ReactNode }) {
  const t = useTranslations('workStatus.conversation');
  const [isOpen, setIsOpen] = useState(false);
  const names = [...new Set(steps.flatMap(({ body }) => body.step.files.map(fileName)))];
  const shown = spelledOut(names.slice(0, NAMED_FILES).join(', '));
  const more = names.length > NAMED_FILES ? t('andMore', { count: names.length - NAMED_FILES }) : '';
  return (
    <div data-testid="talk-reads" className="contents">
      <button type="button" aria-expanded={isOpen} aria-label={[t('read'), shown, more].filter(Boolean).join(', ')} onClick={() => { onPress(); setIsOpen(!isOpen); }} className={PRESSED_LINE_CLASS}>
        <Name isOurs>{t('read')}</Name>
        <span className={REST_CLASS}>
          <span className={cn('min-w-0 truncate', DIM)}>{shown}</span>
          {more ? <span className={cn('flex-none', OURS, DIM)}>{more}</span> : null}
        </span>
      </button>
      {isOpen ? <div className={cn('col-start-2 min-w-0', COLUMNS_CLASS)}>{children}</div> : null}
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

/** What was done after one sentence, in its order, as the terminal shows it. The end of one output stands open, that of the last command that gave one. */
export function StepLines({ of, steps, isAtWork, onPress }: { of: TalkOf; steps: readonly StepLine[]; isAtWork: boolean; onPress: () => void }) {
  const t = useTranslations('workStatus.conversation');
  const [isWhole, setIsWhole] = useState(false);
  const lines = linesOf(steps);
  const most = isAtWork ? MOST_AT_WORK : MOST_LINES;
  const shown = isWhole || lines.length <= most ? lines : lines.slice(1 - most);
  const left = steps.length - shown.flat().length;
  const isNamed = new Set(steps.map(({ body }) => actOf(body.step))).size > 1;
  const told = isAtWork ? undefined : steps.findLast(({ body }) => body.returned === 'kept' && actOf(body.step) === 'ran');
  const itemOf = (line: StepLine, isAlone = true) => <StepItem key={line.id} of={of} line={line} isNamed={isAlone && isNamed} isOnly={!isAtWork && steps.length === 1} isShown={line === told} onPress={onPress} />;
  return (
    <div className={COLUMNS_CLASS}>
      {left > 0 ? <button type="button" data-testid="talk-steps-before" onClick={() => { onPress(); setIsWhole(true); }} className={cn(OURS, PRESSED_CLASS, DIM, 'col-span-2 -mx-1.5 w-fit px-1.5 leading-body hover:text-[color:var(--terminal-foreground)]')}>{t('before', { count: left })}</button> : null}
      {shown.map((line) => (line.length === 1 ? itemOf(line[0]!) : <ReadLine key={line[0]!.id} steps={line} onPress={onPress}>{line.map((step) => itemOf(step, false))}</ReadLine>))}
    </div>
  );
}
