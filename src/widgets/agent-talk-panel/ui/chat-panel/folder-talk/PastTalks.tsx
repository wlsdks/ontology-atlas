import { useState } from 'react';

import { titleWithoutRequest } from '@/shared/lib/agent-request/request-line';
import { useClockTime } from '@/shared/lib/locale-text/use-clock-time';
import { REST_LABEL_CLASS } from '@/shared/ui/agent-dock/first-words';
import { controlClass } from '@/shared/ui/control-class';

import type { HistoryRow } from '../../../model/mapping-run-history';
import type { ChatT } from '../chat-panel-props';
import { ChatAgentMark, type AgentMarks } from './ChatAgentMark';

/** As many as leave the questions in sight in a short window; the rest are in the head's list. */
const SHOWN = 5;

/** The latest conversations of the folder, while the panel holds none. */
export function PastTalks({ t, rows, marks, onPick, onPickRun }: {
  t: ChatT;
  rows: readonly HistoryRow[];
  marks: AgentMarks;
  onPick: (sessionId: string) => void;
  onPickRun: (row: Extract<HistoryRow, { kind: 'run' }>) => void;
}) {
  const [now] = useState(() => Date.now());
  const clockTime = useClockTime(now);
  return (
    <div data-testid="talk-rest-past" className="flex flex-col">
      <p className={REST_LABEL_CLASS}>{t('history')}</p>
      <ul className="-mx-2 flex flex-col">
        {rows.slice(0, SHOWN).map((row) => {
          const isRun = row.kind === 'run';
          const at = Date.parse((isRun ? row.updatedAt : row.session.updatedAt) ?? '');
          return (
            <li key={isRun ? row.key : row.session.sessionId}>
              <button
                type="button"
                onClick={() => (isRun ? onPickRun(row) : onPick(row.session.sessionId))}
                className={controlClass({ shape: 'row', size: 'md', tone: 'strong', className: 'h-9 w-full gap-3 px-2 text-left text-body leading-body' })}
              >
                <ChatAgentMark marks={marks} program={(isRun ? row.sessions[0] : row.session)?.program} />
                <span className="min-w-0 flex-1 truncate">
                  {isRun ? t('mapRun.historyRow', { count: row.sessions.length }) : row.session.title ? titleWithoutRequest(row.session.title) : t('untitled')}
                </span>
                {Number.isNaN(at) ? null : <span className="shrink-0 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{clockTime(at)}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
