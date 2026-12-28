import { titleWithoutRequest } from '@/shared/lib/agent-request/request-line';
import { REST_LABEL_CLASS } from '@/shared/ui/agent-dock/first-words';
import { ASK_ROWS_CLASS } from '@/shared/ui/agent-dock/ask-row';
import { controlClass } from '@/shared/ui/control-class';

import type { HistoryRow } from '../../../model/mapping-run-history';
import type { ChatT } from '../chat-panel-props';
import { ChatAgentMark, type AgentMarks } from './ChatAgentMark';
import { useTimeOfTalk } from './use-time-of-talk';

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
  const timeOf = useTimeOfTalk();
  return (
    <div data-testid="talk-rest-past" className="flex flex-col">
      <p className={REST_LABEL_CLASS}>{t('history')}</p>
      <ul className={ASK_ROWS_CLASS}>
        {rows.slice(0, SHOWN).map((row) => {
          const isRun = row.kind === 'run';
          const time = timeOf(isRun ? row.updatedAt : row.session.updatedAt);
          return (
            <li key={isRun ? row.key : row.session.sessionId}>
              <button
                type="button"
                onClick={() => (isRun ? onPickRun(row) : onPick(row.session.sessionId))}
                className={controlClass({ shape: 'row', size: 'md', tone: 'strong', className: 'h-10 w-full gap-3 rounded-none px-3 text-left text-body leading-body' })}
              >
                <ChatAgentMark marks={marks} program={(isRun ? row.sessions[0] : row.session)?.program} />
                <span className="min-w-0 flex-1 truncate">
                  {isRun ? t('mapRun.historyRow', { count: row.sessions.length }) : row.session.title ? titleWithoutRequest(row.session.title) : t('untitled')}
                </span>
                {time === null ? null : <span className="shrink-0 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{time}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
