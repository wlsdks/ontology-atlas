import { Fragment, memo, useId, useMemo, useState, type ReactNode } from 'react';
import type { Components } from 'react-markdown';
import { useTranslations } from 'use-intl';

import { spelledOutInProse } from '@/features/agent-talk';
import { QueuedMark } from '@/features/talk-box';
import type { TaskEnd } from '@/shared/contract/task-asks';
import { cn } from '@/shared/lib/cn';
import { MaskedWords } from '@/shared/ui/agent-dock/masked-words';
import { ChatMarkdown } from '@/shared/ui/chat-markdown/chat-markdown';
import { CHAT_MARKDOWN } from '@/shared/ui/chat-markdown/chat-markdown-classes';

import { endOf, type TalkGroup, type TalkRow } from '../../../model/talk/talk-rows';
import { partsOfTurn } from '../../../model/talk/turn-parts';
import { workOfTurn, type ChecksOfTask } from '../../../model/talk/work-of-turn';
import { AgentWords } from './AgentWords';
import { Picks, PlanRecord, Record } from './AskedRows';
import { Gap } from './Gap';
import { LeftOpen } from './LeftOpen';
import { LineOfWork } from './LineOfWork';
import { PersonSaid } from './PersonSaid';
import { Folded } from './RowFrame';
import { StepRow, type Doing } from './StepRows';
import { StateLine } from './TalkSeat';
import type { TalkOf } from './use-agent-talk';

export interface TalkGroupRowsProps {
  of: TalkOf;
  group: TalkGroup;
  /** Nothing was said after it. */
  isNewest: boolean;
  checks: ChecksOfTask | null;
  /** Of the turn whose report the task's last end was told with. */
  taskEnd: TaskEnd | null;
  /** Its message waits for the agent. */
  isQueued: boolean;
  /** What its agent does in it now. */
  doing: Doing;
  /** When the question that is open was asked. */
  waitsSince: string | null;
  markdown: Components;
  onPress: () => void;
}

/** A message on the way, or the reason the person gave with a refusal, among the rows of what was done. */
const OnTheWay = ({ testId, children }: { testId: string; children: ReactNode }) => (
  <div data-testid={testId} className="relative py-2.25 pl-7 text-body-lg leading-body-lg text-[color:var(--color-text-primary)] before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-[color:var(--color-divider)]">{children}</div>
);

/** One turn: what the person said, one line of what was done, the newest words, and what they leave open. It is drawn again only when something in it changed. */
export const TalkGroupRows = memo(function TalkGroupRows({ of, group, isNewest, checks, taskEnd, isQueued, doing, waitsSince, markdown, onPress }: TalkGroupRowsProps) {
  const stopped = useTranslations('workStatus.startWork')('stopped');
  const listId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const { requests, way, gapsBefore, newest, gapsAfter } = useMemo(() => partsOfTurn(group), [group]);
  const work = useMemo(() => workOfTurn(group, { checks, isNewest, waitsSince }), [group, checks, isNewest, waitsSince]);
  const hasLine = work.steps.length > 0 || work.waits !== null;
  const last = group.rows.at(-1);
  const rowOnTheWay = (row: TalkRow): ReactNode => {
    switch (row.kind) {
      case 'person': return <OnTheWay key={row.id} testId="talk-reason"><span className="whitespace-pre-wrap">{spelledOutInProse(row.text)}</span></OnTheWay>;
      case 'words': return (
        <OnTheWay key={row.id} testId="talk-words-before">
          <MaskedWords shown={row.text} original={row.original}>
            {(text, showOriginal) => {
              const told = text === row.text ? row.told : undefined;
              return (
                <>
                  <div className={cn(CHAT_MARKDOWN, 'select-text')}><ChatMarkdown text={spelledOutInProse(told ? told.others : text)} components={markdown} />{showOriginal}</div>
                  {told ? <LeftOpen told={told} end={null} isNewest={isNewest} /> : null}
                </>
              );
            }}
          </MaskedWords>
        </OnTheWay>
      );
      case 'steps': return <StepRow key={row.id} of={of} row={row} stops={work.stops} doing={row.id === last?.id ? doing : null} onPress={onPress} />;
      case 'picks': return <Picks key={row.id} picks={row.picks} />;
      case 'plan': return <PlanRecord key={row.id} became={row.became} about={row.about} plan={row.plan} isBackInTerminal={row.isBackInTerminal} onPress={onPress} />;
      case 'record': return <Record key={row.id} {...row} />;
      case 'gap': return <Gap key={row.id} from={row.from} to={row.to} />;
    }
  };
  const gapsOf = (gaps: typeof gapsBefore) => gaps.map(({ id, from, to }) => <Gap key={id} from={from} to={to} />);
  const isAnswered = group.answer !== null;
  // The foot of an older answer, which comes with the pointer, stands in the space between two turns.
  return (
    <div data-talk-group={group.id} className={cn('group/answer flex flex-col', !isNewest && 'has-[>[data-answer=""]:last-child]:-mb-8')}>
      {requests.length === 0 ? null : (
        <div className="flex flex-col gap-2">
          {requests.map((row) => <Fragment key={row.id}><PersonSaid text={row.text} added={row.added} />{isQueued && row.id === group.id ? <QueuedMark className="" /> : null}</Fragment>)}
        </div>
      )}
      {hasLine ? (
        <div className={requests.length > 0 ? 'mt-2' : undefined}>
          <LineOfWork work={work} tookMs={endOf(group.turn)?.tookMs ?? null} listId={way.length > 0 ? listId : null} isOpen={isOpen} onPress={() => { onPress(); setIsOpen(!isOpen); }} />
          {/* What folds is cut at its edges, and an opened row reaches as far as the boxes. */}
          {way.length > 0 ? <div className="-mx-4"><Folded id={listId} isOpen={isOpen}><div data-testid="talk-way" className="px-4 pt-1">{way.map(rowOnTheWay)}</div></Folded></div> : null}
        </div>
      ) : way.some(({ kind }) => kind !== 'steps') ? <div className="mt-3">{way.map(rowOnTheWay)}</div> : null}
      {gapsBefore.length > 0 ? <div className="mt-3">{gapsOf(gapsBefore)}</div> : null}
      {newest.length === 0 ? null : (
        <div data-answer={isAnswered ? '' : undefined} className={cn('flex flex-col gap-3', hasLine ? 'mt-3' : requests.length > 0 && 'mt-4')}>
          {newest.map((row, at) => row.kind === 'gap' ? <Gap key={row.id} from={row.from} to={row.to} /> : (
            <div key={row.id}>
              <AgentWords row={row} markdown={markdown} isAnswer={isAnswered && at === 0} foot={isAnswered && !newest.slice(at + 1).some(({ kind }) => kind === 'words') ? { end: group.end } : null} taskEnd={taskEnd} isNewest={isNewest} />
            </div>
          ))}
        </div>
      )}
      {gapsAfter.length > 0 ? <div className={requests.length + newest.length > 0 || hasLine ? 'mt-3' : undefined}>{gapsOf(gapsAfter)}</div> : null}
      {/* Of the newest turn the seat under it says so. */}
      {group.isStopped && !isNewest ? <div data-testid="talk-was-stopped" className="@container mt-3"><StateLine glyph="stopped">{stopped}</StateLine></div> : null}
    </div>
  );
});
