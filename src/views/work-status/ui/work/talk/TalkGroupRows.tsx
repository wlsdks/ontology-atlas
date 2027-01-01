import { Fragment, memo, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import type { Components } from 'react-markdown';
import { useTranslations } from 'use-intl';

import { spelledOut, spelledOutInProse } from '@/features/agent-talk';
import { QueuedMark } from '@/features/talk-box';
import { withoutPictureLines } from '@/shared/lib/agent-chat/chat-pictures';
import { MessagePictures } from '@/shared/ui/agent-dock/message-pictures';
import { cn } from '@/shared/lib/cn';
import { isExternalHttpUrl } from '@/shared/lib/desktop-shell/tauri-external-link';
import { useClockTime } from '@/shared/lib/locale-text/use-clock-time';
import { Button } from '@/shared/ui';
import { isShortRequest } from '@/shared/ui/agent-dock/chat-message';
import { MaskedWords } from '@/shared/ui/agent-dock/masked-words';
import { PersonWords } from '@/shared/ui/agent-dock/person-words';
import { ChatMarkdown } from '@/shared/ui/chat-markdown/chat-markdown';
import { CHAT_MARKDOWN } from '@/shared/ui/chat-markdown/chat-markdown-classes';
import { chatMarkdownFrames } from '@/shared/ui/chat-markdown/chat-markdown-frames';
import { Address } from '@/shared/ui/chat-markdown/plan-text';
import { controlClass } from '@/shared/ui/control-class';
import { AskedThing } from '@/widgets/work-monitor';

import { failuresOf, type TalkGroup, type TalkRow } from '../../../model/talk/talk-rows';
import { AnswerFoot } from '../pass/AnswerFoot';
import { useMissingKeys } from './past-talk';
import { Decided, RowFrame } from './RowFrame';
import { StepRow, type Doing } from './StepRows';
import { StateLine } from './TalkSeat';
import { GapClock } from './gap-clock';
import { TERMINAL_CLASS } from './talk-classes';
import type { TalkOf } from './use-agent-talk';
import { useShownCommand } from './use-shown-command';

/** A link to the web leads there; a picture and any other address are there to be read, and nothing is loaded. */
const ADDRESSES: Components = {
  a: ({ href = '', children }) =>
    isExternalHttpUrl(href) ? <a href={href} target="_blank" rel="noreferrer">{children}</a> : <>{children}{String(children) === href ? null : <Address of={href} />}</>,
  img: ({ alt, src }) => <>{alt}<Address of={String(src ?? '')} /></>,
};

/** A code block reaches as far as the other boxes, and its code stands in line with the words. */
const WORDS_CLASS = 'select-text text-pretty [&>[data-chat-code]]:-mx-4 [&>[data-chat-code]]:rounded-panel [&>[data-chat-code]>div]:pl-3.75 [&>[data-chat-code]>div]:pr-2 [&>[data-chat-code]>pre]:px-3.75';

/** Once a turn has its answer, what was said on the way there steps back behind it. */
const BEFORE_CLASS = 'text-[color:var(--color-text-tertiary)] [&_*]:text-inherit!';

/** A table lies free as the prose does: thin lines and no box, what is compared at its left. */
const OPEN_TABLE: Components = {
  table: ({ node: _node, ...props }) => (
    <div className="atlas-scroll-quiet my-4 overflow-x-auto">
      <table {...props} className="w-full border-collapse text-left text-body leading-body [&_td]:border-t [&_td]:border-[color:var(--color-divider)] [&_td]:py-2 [&_td]:align-top [&_td]:text-[color:var(--color-text-secondary)] [&_td:first-child]:text-[color:var(--color-text-primary)] [&_td:not(:last-child)]:pr-4 [&_th]:pb-1.5 [&_th]:font-normal [&_th]:text-[color:var(--color-text-tertiary)] [&_th:not(:last-child)]:pr-4" />
    </div>
  ),
};

export function useTalkMarkdown(): Components {
  const t = useTranslations('agentTalk');
  return useMemo(() => ({ ...chatMarkdownFrames({ copy: t('codeCopy'), copied: t('codeCopied') }), ...OPEN_TABLE, ...ADDRESSES }), [t]);
}

/** A message to the agent, wherever it was written; a long one shows its first lines and opens. */
const Said = memo(function Said({ text, added }: { text: string; added: string | null }) {
  const t = useTranslations('workStatus.conversation');
  const me = useTranslations('talkBox')('me');
  const [isWhole, setIsWhole] = useState(false);
  const [isCut, setIsCut] = useState(false);
  const words = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const element = words.current;
    if (!element || isWhole) return undefined;
    const observer = new ResizeObserver(() => setIsCut(element.scrollHeight > element.clientHeight + 1));
    observer.observe(element);
    return () => observer.disconnect();
  }, [isWhole, text]);
  return (
    <PersonWords data-testid="talk-person" me={me} isTitle={isShortRequest(withoutPictureLines(text))} pictures={<MessagePictures text={text} />}>
      <span ref={words} className={cn('block wrap-anywhere', !isWhole && 'line-clamp-12')}>{spelledOutInProse(withoutPictureLines(text))}</span>
      {isCut && !isWhole ? <Button size="xs" variant="outline" data-testid="talk-all-words" className="mt-2" onClick={() => setIsWhole(true)}>{t('allWords')}</Button> : null}
      {added === null ? null : <Added text={added} />}
    </PersonWords>
  );
});

/** Atlas put it behind the person's words and it went out with them, so it is told apart and can be read. */
function Added({ text }: { text: string }) {
  const t = useTranslations('workStatus.conversation');
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button type="button" data-testid="talk-added" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)} className={controlClass({ shape: 'link', tone: 'default', hoverInk: 'strong', className: 'mt-1 flex gap-1 text-label' })}>
        <ChevronRight aria-hidden size={12} className={cn('flex-none transition-transform duration-[var(--motion-fast)] motion-reduce:transition-none', isOpen && 'rotate-90')} />
        {t('addedReport')}
      </button>
      {isOpen ? <span data-testid="talk-added-text" className="mt-1 block text-label leading-label text-[color:var(--color-text-secondary)] wrap-anywhere">{text}</span> : null}
    </>
  );
}

/** What the person was asked, and what they picked at its right. */
const Picks = ({ picks }: { picks: Extract<TalkRow, { kind: 'picks' }>['picks'] }) => picks.map(({ question, answer }) => (
  <RowFrame key={question} testId="talk-picks" title={spelledOut(question)} label="" end={<Decided>{spelledOut(answer)}</Decided>} />
));

function Record({ said, about, isBackInTerminal }: Extract<TalkRow, { kind: 'record' }>) {
  const t = useTranslations('workStatus.conversation');
  const { shown, whole } = useShownCommand()(about);
  const became = isBackInTerminal ? t('answeredThere') : t(said === 'asked' ? 'asked' : 'refused');
  return <RowFrame testId="talk-record" hint={whole} label="" title={<span className={cn(TERMINAL_CLASS, 'block truncate')}>{shown}</span>} end={said === 'refused' ? <Decided>{became}</Decided> : became} />;
}

const PRESSED_OF = { planAllowed: 'planGo', planKept: 'planKeep' } as const;

/** A plan the person was asked about, and what they said to it. It opens to the plan. */
const PlanRecord = memo(function PlanRecord({ became, about, plan, isBackInTerminal, onPress }: Omit<Extract<TalkRow, { kind: 'plan' }>, 'kind' | 'id'> & { onPress: () => void }) {
  const t = useTranslations('workStatus.conversation');
  const ofCard = useTranslations('workStatus.answerHere');
  const [isOpen, setIsOpen] = useState(false);
  const shown = spelledOut(about);
  const said = became === 'asked' ? t(isBackInTerminal ? 'answeredThere' : 'asked') : ofCard(PRESSED_OF[became]);
  return (
    <RowFrame
      testId="talk-plan"
      ground="page"
      title={shown}
      label={[shown, said].filter(Boolean).join(', ')}
      end={became === 'asked' ? said : <Decided>{said}</Decided>}
      isOpen={isOpen}
      onPress={plan.trim() === '' ? undefined : () => { onPress(); setIsOpen(!isOpen); }}
    >
      <div data-testid="talk-plan-text"><AskedThing what={{ kind: 'plan', plan }} /></div>
    </RowFrame>
  );
});

function Gap({ from, to }: { from: string | null; to: string | null }) {
  const missing = useMissingKeys();
  const t = useTranslations('workStatus.conversation');
  const clock = useClockTime(useContext(GapClock));
  const [start, end] = [from, to].map((moment) => (moment === null ? null : clock(Date.parse(moment))));
  const time = end ?? start;
  return (
    <p data-testid="talk-gap" className="flex items-center gap-3 py-1 text-body leading-body text-[color:var(--color-text-secondary)]">
      <span>{start && end && start !== end ? t(missing.gap, { from: start, to: end }) : time ? t(missing.gapAround, { time }) : t(missing.earlier)}</span>
      <span aria-hidden className="min-w-0 flex-1 border-t border-dashed border-[color:var(--color-border-strong)]" />
    </p>
  );
}

/** More rows than this in a run stand folded in a turn that is over, but for the last ones. */
const MOST_ROWS = 8;
const LAST_ROWS = 5;
/** A talk of one turn with so few rows keeps the last one open as it ends. */
const SHORT_ROWS = 2;

const isLined = ({ kind }: TalkRow): boolean => kind === 'steps' || kind === 'picks' || kind === 'plan' || kind === 'record';

/** The rows of a turn, those that stand under one another as one run. */
function runsOf(rows: readonly TalkRow[]): { isLined: boolean; rows: TalkRow[] }[] {
  const runs: { isLined: boolean; rows: TalkRow[] }[] = [];
  for (const row of rows) {
    const last = runs.at(-1);
    if (last?.isLined && isLined(row)) last.rows.push(row);
    else runs.push({ isLined: isLined(row), rows: [row] });
  }
  return runs;
}

/** A long run, its beginning behind one row. */
function Run({ rows, isFolded, onPress, children }: { rows: readonly TalkRow[]; isFolded: boolean; onPress: () => void; children: (row: TalkRow) => ReactNode }) {
  const t = useTranslations('workStatus.conversation');
  // Decided as it is first drawn: a run that folds as its turn ends would move what is read.
  const [canFold] = useState(isFolded && rows.length > MOST_ROWS);
  const [isOpen, setIsOpen] = useState(false);
  if (!canFold) return <div>{rows.map(children)}</div>;
  const before = rows.slice(0, -LAST_ROWS);
  const steps = before.flatMap((row) => (row.kind === 'steps' ? [row] : []));
  const failed = steps.reduce((sum, { kinds }) => sum + (failuresOf(kinds).passedSince ? 0 : failuresOf(kinds).failed), 0);
  const words = t('before', { count: steps.reduce((sum, row) => sum + row.steps.length, before.length - steps.length) });
  const end = [failed > 0 ? t('failedCount', { count: failed }) : '', before.some((row) => row.kind === 'record' && (row.said === 'refused' || row.said === 'notLetGo')) ? t('refused') : ''].filter(Boolean).join(', ');
  return (
    <div>
      <RowFrame testId="talk-before" ground="page" title={<span className="text-[color:var(--color-text-secondary)]">{words}</span>} label={[words, end].filter(Boolean).join(', ')} end={end} isOpen={isOpen} onPress={() => { onPress(); setIsOpen(!isOpen); }}>
        <div className="-ml-7">{before.map(children)}</div>
      </RowFrame>
      {rows.slice(-LAST_ROWS).map(children)}
    </div>
  );
}

/** One turn as it is drawn. It is drawn again only when something in it changed. */
export const TalkGroupRows = memo(function TalkGroupRows({ of, group, isNewest, isAlone, isQueued, doing, markdown, onPress }: { of: TalkOf; group: TalkGroup; /** Nothing was said after it. */ isNewest: boolean; /** The conversation has no other turn. */ isAlone: boolean; /** Its message waits for the agent. */ isQueued: boolean; /** What its agent does in it now. */ doing: Doing; markdown: Components; onPress: () => void }) {
  const stopped = useTranslations('workStatus.startWork')('stopped');
  const last = group.rows.at(-1);
  const lastSteps = group.rows.findLast(({ kind }) => kind === 'steps');
  const isShort = isAlone && !group.isOpen && group.rows.filter(({ kind }) => kind === 'steps').length <= SHORT_ROWS;
  const drawn = (row: TalkRow): ReactNode => {
    switch (row.kind) {
      case 'person': return <Fragment key={row.id}><Said text={row.text} added={row.added} />{isQueued && row.id === group.id ? <QueuedMark className="mt-2 pl-7" /> : null}</Fragment>;
      case 'words': {
        const isAnswer = row.id === group.answer;
        // The same element before and after its turn ends: words drawn anew would leave the page for a moment.
        return (
          <div key={row.id} data-answer={isAnswer ? '' : undefined} className={isAnswer ? 'group/answer' : undefined}>
            <MaskedWords shown={row.text} original={row.original}>
              {(text, showOriginal) => (
                <>
                  <div data-testid="talk-words" className={cn(CHAT_MARKDOWN, WORDS_CLASS, group.answer !== null && !isAnswer && BEFORE_CLASS)}><ChatMarkdown text={spelledOutInProse(text)} components={markdown} />{showOriginal}</div>
                  {isAnswer ? <AnswerFoot text={text} masked={row.text} original={row.original} end={group.end} isNewest={isNewest} /> : null}
                </>
              )}
            </MaskedWords>
          </div>
        );
      }
      case 'steps': return <StepRow key={row.id} of={of} row={row} doing={row === last ? doing : null} isLast={row === last} staysOpen={isShort && row === lastSteps} onPress={onPress} />;
      case 'picks': return <Picks key={row.id} picks={row.picks} />;
      case 'plan': return <PlanRecord key={row.id} became={row.became} about={row.about} plan={row.plan} isBackInTerminal={row.isBackInTerminal} onPress={onPress} />;
      case 'record': return <Record key={row.id} {...row} />;
      case 'gap': return <Gap key={row.id} from={row.from} to={row.to} />;
    }
  };
  return (
    <div data-talk-group={group.id} className="flex flex-col">
      {runsOf(group.rows).map((run, at) => (
        <div key={run.rows[0]!.id} className={at === 0 ? undefined : run.isLined ? 'mt-3' : 'mt-5'}>
          {run.isLined ? <Run rows={run.rows} isFolded={!group.isOpen} onPress={onPress}>{drawn}</Run> : drawn(run.rows[0]!)}
        </div>
      ))}
      {/* Of the newest turn the seat under it says so. */}
      {group.isStopped && !isNewest ? <div data-testid="talk-was-stopped" className="@container mt-3"><StateLine glyph="stopped">{stopped}</StateLine></div> : null}
    </div>
  );
});
