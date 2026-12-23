import { Fragment } from 'react';
import type { Components } from 'react-markdown';

import { cn } from '@/shared/lib/cn';
import { CHAT_TURN_START_CLASS } from '@/shared/ui/agent-dock/chat-message';
import { ChatToolRun } from '@/shared/ui/agent-dock/chat-tool-row';

import type { groupEvents, TranscriptToolRow } from '../../group-events';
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
}

export function TranscriptRows({
  items,
  busy,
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
}: TranscriptRowsProps) {
  return items.map((item, index) => {
    const turnThoughts = thoughts.byTurnEnd.get(index);
    const row = itemRow(item, index);
    if (!turnThoughts) return row;
    return (
      <div key={`${item.kind === 'event' ? item.event.id : item.id}-thoughts`} className="flex flex-col gap-1.5">
        {row}
        <div className="flex">
          <TurnThoughts events={turnThoughts} knownSlugs={knownSlugs} onHoverSlug={onHoverSlug} markdownComponents={markdownComponents} />
        </div>
      </div>
    );
  });

  function toolRow(row: TranscriptToolRow) {
    const entry = (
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
        declined={declinedToolIds.has(row.event.id)}
        stopped={stoppedToolIds.has(row.event.id)}
      />
    );
    return row.showsRule ? <Fragment key={row.id}><WikiRuleLine />{entry}</Fragment> : entry;
  }

  function itemRow(item: TranscriptRowsProps['items'][number], index: number) {
    if (item.kind === 'toolRun') {
      // Thoughts are drawn elsewhere, so one after the calls is not yet the next step.
      const movedOn = !busy || items.slice(index + 1).some((later) => later.kind !== 'workGroup');
      return (
        <ChatToolRun
          key={item.id}
          data-acp-entry="tool-run"
          data-tool-run-count={item.count}
          data-tool-run-rows={item.rows.length}
        >
          {readStretches(item.rows, movedOn, declinedToolIds).map((part) =>
            part.kind === 'reads'
              ? <ReadsFold key={part.id} stretch={part} renderRow={toolRow} keepPlace={keepPlace} />
              : toolRow(part.row))}
        </ChatToolRun>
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
          live={false}
          awaiting={false}
          declined={false}
        />
      </div>
    );
  }
}
