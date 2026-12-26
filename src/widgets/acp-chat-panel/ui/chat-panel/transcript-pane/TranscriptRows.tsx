import { Fragment, type ReactNode } from 'react';
import type { Components } from 'react-markdown';

import { cn } from '@/shared/lib/cn';
import { CHAT_TURN_START_CLASS } from '@/shared/ui/agent-dock/chat-message';
import { ChatToolRun } from '@/shared/ui/agent-dock/chat-tool-row';

import type { groupEvents, TranscriptItem, TranscriptToolRow } from '../../group-events';
import { readStretches } from '../../read-stretches';
import { AppliedRunNotice } from '../../transcript/AppliedRunNotice';
import { ReadsFold } from '../../transcript/ReadsFold';
import { TranscriptEntry } from '../../transcript/TranscriptEntry';
import { TurnThoughts } from '../../transcript/TurnThoughts';
import { WikiRuleLine } from '../../transcript/WikiRuleLine';
import type { AnswerFold, NoticeActions } from '../chat-panel-props';
import type { TranscriptThoughts } from './transcript-thoughts';

interface TranscriptRowsProps {
  items: ReturnType<typeof groupEvents>;
  busy: boolean;
  /** Whether a person can see the panel; text that arrives in one put away is not typed out. */
  seen: boolean;
  knownSlugs?: ReadonlySet<string>;
  onHoverSlug?: (slug: string | null) => void;
  markdownComponents: Components;
  noticeActions: NoticeActions | null;
  liveToolIds: ReadonlySet<string>;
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
const turnIdOf = (item: TranscriptItem) => (item.kind === 'event' && item.event.kind === 'user' ? item.event.id : null);

export function TranscriptRows({
  items,
  busy,
  seen,
  knownSlugs,
  onHoverSlug,
  markdownComponents,
  noticeActions,
  liveToolIds,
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
        live={liveToolIds.has(row.event.id)}
        still={silent && liveToolIds.has(row.event.id)}
        awaiting={row.event.id === awaitingToolId}
        declined={declinedToolIds.has(row.event.id) || row.event.refused === true}
        stopped={stoppedToolIds.has(row.event.id)}
      />
    );
  }

  function itemRow(item: TranscriptRowsProps['items'][number], index: number) {
    if (item.kind === 'toolRun') {
      // Thoughts are drawn elsewhere, so one after the calls is not yet the next step.
      const movedOn = !busy || items.slice(index + 1).some((later) => later.kind !== 'workGroup');
      // The rule stands over the hairline of the rows it speaks for, so the run parts there.
      const ruleAt = item.rows.findIndex((row) => row.showsRule);
      const run = (rows: readonly TranscriptToolRow[], isOver: boolean) => (
        <ChatToolRun
          key={rows[0]!.id}
          data-acp-entry="tool-run"
          data-tool-run-count={ruleAt > 0 ? rows.length : item.count}
          data-tool-run-rows={rows.length}
        >
          {readStretches(rows, isOver, declinedToolIds).map((part) =>
            part.kind === 'reads'
              ? <ReadsFold key={part.id} stretch={part} renderRow={toolRow} keepPlace={keepPlace} />
              : toolRow(part.row))}
        </ChatToolRun>
      );
      const before = ruleAt < 0 ? item.rows : item.rows.slice(0, ruleAt);
      return (
        <div className="flex flex-col gap-1">
          {before.length > 0 ? run(before, movedOn || ruleAt > 0) : null}
          {ruleAt >= 0 ? <WikiRuleLine /> : null}
          {ruleAt >= 0 ? run(item.rows.slice(ruleAt), movedOn) : null}
        </div>
      );
    }
    if (item.kind === 'workGroup') return null;
    if (item.kind === 'appliedRun') return <AppliedRunNotice key={item.id} count={item.events.length} />;

    const turnStart = item.event.kind === 'user' && index > 0;
    return (
      <div
        key={item.event.id}
        data-turn-start={turnStart ? 'true' : undefined}
        className={cn('flex flex-col', turnStart && CHAT_TURN_START_CLASS)}
      >
        <TranscriptEntry
          event={item.event}
          knownSlugs={knownSlugs}
          onHoverSlug={onHoverSlug}
          markdownComponents={markdownComponents}
          noticeActions={noticeActions}
          fold={answerFold && foldedAnswerIds.has(item.event.id) ? answerFold : null}

          streaming={busy && index === items.length - 1}
          seen={seen}
          live={false}
          awaiting={false}
          declined={false}
        />
      </div>
    );
  }
}
