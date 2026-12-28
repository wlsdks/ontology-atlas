import type { RefObject } from 'react';

import { titleWithoutRequest } from '@/shared/lib/agent-request/request-line';
import { nameOfProgram } from '@/shared/lib/agent-chat/talk/talk-program';
import { cn } from '@/shared/lib/cn';
import { RowButton, Surface } from '@/shared/ui';
import { badgeClass } from '@/shared/ui/badge-class';

import type { HistoryRow } from '../../model/mapping-run-history';
import type { ChatT } from './chat-panel-props';
import { ChatAgentMark, type AgentMarks } from './folder-talk/ChatAgentMark';
import { useTimeOfTalk } from './folder-talk/use-time-of-talk';
import { useProgramOfPanel } from './talk/program-context';

interface HistoryPopoverProps {
  t: ChatT;
  open: boolean;
  /** Its button stands in the head, so the list hangs from there. */
  isUnderHead: boolean;
  /** Past conversations, a run's requests as one row. */
  rows: readonly HistoryRow[];
  marks: AgentMarks;
  /** The agent's list could not be read: said in the popover, so an empty history is not taken for "no past chats". */
  unreadable: boolean;
  listRef: RefObject<HTMLUListElement | null>;
  edge: { top: boolean; bottom: boolean };
  mask: string | undefined;
  onMeasure: () => void;
  onPick: (sessionId: string) => void;
  onPickRun: (row: Extract<HistoryRow, { kind: 'run' }>) => void;
}

function RowDetail({ updatedAt, stands }: { updatedAt: string | null; stands: string | null }) {
  const timeOf = useTimeOfTalk();
  return [timeOf(updatedAt), stands].filter(Boolean).join(' · ') || '\u00A0';
}

export function HistoryPopover({
  t,
  open,
  isUnderHead,
  rows,
  marks,
  unreadable,
  listRef,
  edge,
  mask,
  onMeasure,
  onPick,
  onPickRun,
}: HistoryPopoverProps) {
  const { name: programName } = useProgramOfPanel();
  return (
    <div className={cn('pointer-events-none absolute inset-x-0 z-20 flex justify-end', isUnderHead ? '-top-1' : 'bottom-full mb-2 px-[var(--card-pad)]')}>
      <Surface
        open={open && (rows.length > 0 || unreadable)}
        origin={isUnderHead ? 'top right' : 'bottom right'}
        motion="overlay"
        className="pointer-events-auto w-[min(320px,100%)]"
      >
        <div className="overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)] shadow-[var(--shadow-elevation-2)]">
          <div className="flex items-center justify-between gap-2 border-b border-[color:var(--color-divider)] px-3 py-2">
            <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">
              {t('history')}
            </p>
            <span
              className={badgeClass({
                shape: 'micro',
                className:
                  'bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-quaternary)]',
              })}
            >
              {rows.length}
            </span>
          </div>
          {unreadable ? (
            <p
              data-testid="talk-history-unreadable"
              className="px-3 py-2 text-caption leading-label text-[color:var(--color-text-tertiary)]"
            >
              {t('historyUnreadable')}
            </p>
          ) : null}
          <ul
            ref={listRef}
            onScroll={onMeasure}
            data-testid="talk-history-list"
            data-edge-overflow={
              edge.top && edge.bottom
                ? 'both'
                : edge.bottom
                  ? 'bottom'
                  : edge.top
                    ? 'top'
                    : undefined
            }
            style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
            className="atlas-scroll-quiet grid max-h-64 gap-0.5 overflow-y-auto p-1"
          >
            {rows.map((row) => {
              const run = row.kind === 'run';
              const stands = run || !row.session.cannotGoOn
                ? null
                : t(`historyCannotGoOn.${row.session.cannotGoOn}`, { program: row.session.program ? nameOfProgram(row.session.program) : programName });
              return (
                <li key={run ? row.key : row.session.sessionId}>
                  <RowButton
                    data-testid={run ? 'talk-history-run' : 'talk-history-item'}
                    data-session-id={run ? undefined : row.session.sessionId}
                    onClick={() => (run ? onPickRun(row) : onPick(row.session.sessionId))}
                    hoverSurface="lift"
                    hoverInk="strong"
                    className="w-full"
                  >
                    <ChatAgentMark marks={marks} program={(run ? row.sessions[0] : row.session)?.program} />
                    <span className="grid min-w-0 flex-1 gap-0.5 text-left">
                      <span className="truncate text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
                        {run ? t('mapRun.historyRow', { count: row.sessions.length }) : row.session.title ? titleWithoutRequest(row.session.title) : t('untitled')}
                      </span>

                      <span className="truncate text-label leading-label text-[color:var(--color-text-quaternary)]">
                        <RowDetail updatedAt={run ? row.updatedAt : row.session.updatedAt} stands={stands} />
                      </span>
                    </span>
                  </RowButton>
                </li>
              );
            })}
          </ul>
        </div>
      </Surface>
    </div>
  );
}
