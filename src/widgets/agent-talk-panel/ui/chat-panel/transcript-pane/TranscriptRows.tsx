import { Fragment, type ReactNode } from 'react';
import type { Components } from 'react-markdown';

import { cn } from '@/shared/lib/cn';
import { CHAT_TURN_START_CLASS } from '@/shared/ui/agent-dock/chat-message';
import { ChatToolRun } from '@/shared/ui/agent-dock/chat-tool-row';
import { WordsOnShow } from '@/shared/ui/agent-dock/words-on-show';

import type { groupEvents, TranscriptItem, TranscriptToolRow } from '../../group-events';
import { readStretches } from '../../read-stretches';
import { ReadsFold } from '../../transcript/ReadsFold';
import { TranscriptEntry } from '../../transcript/TranscriptEntry';
import { TurnThoughts } from '../../transcript/TurnThoughts';
import type { AnswerFold, NoticeActions } from '../chat-panel-props';
import type { TranscriptThoughts } from './transcript-thoughts';

interface TranscriptRowsProps {
  items: ReturnType<typeof groupEvents>;
  busy: boolean;
  /** Whether a person can see the conversation: text that arrives in one they cannot is not typed out, and an original that was opened closes. */
  seen: boolean;
  knownSlugs?: ReadonlySet<string>;
  onHoverSlug?: (slug: string | null) => void;
  markdownComponents: Components;
  noticeActions: NoticeActions | null;
  liveToolIds: ReadonlySet<string>;
  /** Open calls of turns that are over, whose commands still run. */
  leftToolIds: ReadonlySet<string>;
  /** The turn has gone silent: its open rows keep their words and hold still. */
  silent: boolean;
  awaitingToolId: string | null;
  declinedToolIds: ReadonlySet<string>;
  stoppedToolIds: ReadonlySet<string>;
  thoughts: TranscriptThoughts;
  answerFold: AnswerFold | null;
  foldedAnswerIds: ReadonlySet<string>;
  /** Moves the conversation by what changed above the reader. */
  keepPlace: (changedPx: number) => void;
  /** What stands under one turn, by the id of the message that began it. */
  underTurn: (turnId: string) => ReactNode;
}

/** The message that began a turn, where the item is one. */
const turnIdOf = (item: TranscriptItem | undefined) => (item?.kind === 'event' && item.event.kind === 'user' ? item.event.id : null);

export function TranscriptRows({
  items,
  busy,
  seen,
  knownSlugs,
  onHoverSlug,
  markdownComponents,
  noticeActions,
  liveToolIds,
  leftToolIds,
  silent,
  awaitingToolId,
  declinedToolIds,
  stoppedToolIds,
  thoughts,
  answerFold,
  foldedAnswerIds,
  keepPlace,
  underTurn,
}: TranscriptRowsProps) {
  let turnId: string | null = null;
  const beside = (index: number, by: 1 | -1) => {
    let at = index + by;
    while (items[at]?.kind === 'workGroup') at += by;
    return items[at];
  };
  const last = items.findLast(({ kind }) => kind !== 'workGroup');
  // The turn's latest change stands open while the work goes on, and closes once the answer begins.
  const openId = busy && last?.kind === 'toolRun'
    ? last.rows.findLast(({ step, event }) => step?.object === 'file' && step.act !== 'read' && event.status === 'completed')?.id ?? null
    : null;
  return items.flatMap((item, index) => {
    turnId = turnIdOf(item) ?? turnId;
    const row = framedRow(item, index);
    const next = items[index + 1];
    const under = turnId !== null && (next === undefined || turnIdOf(next) !== null) ? underTurn(turnId) : null;
    // Beside the row, not around it: what comes under a turn later must not mount its rows again.
    return under ? [row, <Fragment key={`${turnId}-under`}>{under}</Fragment>] : [row];
  });

  function framedRow(item: TranscriptRowsProps['items'][number], index: number) {
    const turnThoughts = thoughts.byTurnEnd.get(index);
    const row = itemRow(item, index);
    // A run is framed from the start: gaining its thoughts later must not mount its folds again.
    if (!turnThoughts && item.kind !== 'toolRun') return row;
    return (
      <div key={`${item.kind === 'event' ? item.event.id : item.id}-thoughts`} className="flex flex-col gap-1.5">
        {row}
        {turnThoughts ? (
          <div className="flex">
            <TurnThoughts events={turnThoughts} knownSlugs={knownSlugs} onHoverSlug={onHoverSlug} markdownComponents={markdownComponents} />
          </div>
        ) : null}
      </div>
    );
  }

  function toolRow(row: TranscriptToolRow) {
    return (
      <TranscriptEntry
        key={row.id}
        event={row.event}
        step={row.step}
        repeat={row.repeat}
        knownSlugs={knownSlugs}
        onHoverSlug={onHoverSlug}
        markdownComponents={markdownComponents}
        noticeActions={noticeActions}
        live={liveToolIds.has(row.event.id) || leftToolIds.has(row.event.id)}
        still={silent && liveToolIds.has(row.event.id)}
        awaiting={row.event.id === awaitingToolId}
        declined={declinedToolIds.has(row.event.id) || row.event.refused === true}
        stopped={stoppedToolIds.has(row.event.id)}
        isLatestChange={row.id === openId}
      />
    );
  }

  function itemRow(item: TranscriptRowsProps['items'][number], index: number) {
    if (item.kind === 'toolRun') {
      // Thoughts are drawn elsewhere, so one after the calls is not yet the next step.
      const movedOn = !busy || items.slice(index + 1).some((later) => later.kind !== 'workGroup');
      return (
        <ChatToolRun isJoined={turnIdOf(beside(index, -1)) !== null} data-talk-entry="tool-run" data-tool-run-count={item.count} data-tool-run-rows={item.rows.length}>
          {readStretches(item.rows, movedOn, declinedToolIds).map((part) =>
            part.kind === 'reads'
              ? <ReadsFold key={part.id} stretch={part} renderRow={toolRow} keepPlace={keepPlace} />
              : toolRow(part.row))}
        </ChatToolRun>
      );
    }
    if (item.kind === 'workGroup') return null;

    const turnStart = item.event.kind === 'user' && index > 0;
    return (
      <div
        key={item.event.id}
        data-turn-start={turnStart ? 'true' : undefined}
        className={cn('flex flex-col', turnStart && CHAT_TURN_START_CLASS)}
      >
        <WordsOnShow value={seen}>
          <TranscriptEntry
            event={item.event}
            knownSlugs={knownSlugs}
            onHoverSlug={onHoverSlug}
            markdownComponents={markdownComponents}
            noticeActions={noticeActions}
            isJoined={beside(index, 1)?.kind === 'toolRun'}
            fold={answerFold && foldedAnswerIds.has(item.event.id) ? answerFold : null}

            streaming={busy && index === items.length - 1}
            seen={seen}
            live={false}
            awaiting={false}
            declined={false}
          />
        </WordsOnShow>
      </div>
    );
  }
}
