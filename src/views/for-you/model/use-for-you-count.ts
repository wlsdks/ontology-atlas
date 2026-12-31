import { useEffect, useMemo, useRef, useState } from 'react';

import { useVaultSessionIdentityScope } from '@/entities/vault-session';
import { useBoundCodeFolder } from '@/features/harness-report';
import { isTurnActive, turnScreen, useWorkRunSnapshot } from '@/features/work-run';
import { readForYouRowCount } from '@/shared/lib/vault-folder/native-vault/tauri-for-you';
import { useWaitingAgents } from '@/shared/lib/work-status/waiting-agents';
import type { AnswerTurn } from '@/widgets/agent-talk-panel';

import { answerStageOf, isQuestionGone, isUnderWay } from './answer-turn';
import { useListedSessionCount } from './listed-sessions';
import { useFolderAnswers } from './sent-answers';
import { agentsFolderOf, useAskRows, useAutoPullNeeds, useCutOffActs } from './use-for-you-sources';
import { closedPageWaits, useWaitingTaskRows } from './waiting-tasks';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

/** The questions a count read at `readAt` still holds though the person has answered them: one on its way, or one written after the read. */
export function answeredSince(turns: Iterable<AnswerTurn>, readAt: number): number {
  let answered = 0;
  for (const turn of turns) if (isUnderWay(turn) || (isQuestionGone(answerStageOf(turn)) && (turn.endedAt ?? 0) >= readAt)) answered += 1;
  return answered;
}

/**
 * The rail's count: the Atlas asks open in this folder's docks,
 * the changes of Atlas with no recorded ending, Auto-pull where it needs the person,
 * and the documents' rows from the counts-only read (no row text crosses the bridge), less the
 * questions whose answer is being written. The read runs in an effect, after the first paint, and
 * again only when `folderStamp` (the folder's fingerprint) changes, one of the folder's Unverified
 * turns ends, or an answer settled or was undone; never while an answer is being written, when the
 * document may already have lost the question the count takes away. The open page's list of sessions
 * is the count of them; without it the count is what the menu bar knows and the tasks Atlas heard
 * ask, so no list is read for the rail.
 */
export function useForYouCount(rootPath: string | null, folderStamp: unknown): number {
  const asks = useAskRows(rootPath).length;
  const acts = useCutOffActs();
  const agentsFolder = agentsFolderOf(rootPath, useBoundCodeFolder());
  const tasks = useWaitingTaskRows(rootPath, agentsFolder);
  const known = useWaitingAgents();
  const listed = useListedSessionCount();
  const sessions = listed === null ? closedPageWaits(known, agentsFolder, tasks) : Math.max(listed, tasks.length);
  const cutOff = rootPath && acts.status === 'ready' ? acts.rows.length : 0;
  const pulls = useAutoPullNeeds(rootPath).length;
  const folder = useVaultSessionIdentityScope();
  const snapshot = useWorkRunSnapshot();
  const { turns, stamp } = useFolderAnswers(rootPath);
  const answering = useMemo(() => [...turns.values()].some(isUnderWay), [turns]);
  const turnEnds = useMemo(() => {
    const ended: number[] = [];
    for (const entry of snapshot.runs.values()) {
      if (entry.kind === 'turn' && entry.run.folder === folder && turnScreen(entry.run) === 'unverified' && !isTurnActive(entry.run)) ended.push(entry.run.id);
    }
    return ended.join(',');
  }, [folder, snapshot]);
  const [count, setCount] = useState<{ rootPath: string; value: number; readAt: number } | null>(null);
  const counted = useRef<string | null>(null);
  useEffect(() => {
    if (!rootPath || (answering && counted.current === rootPath)) return;
    let current = true;
    const readAt = Date.now();
    void readForYouRowCount(rootPath).then(
      (value) => {
        if (!current) return;
        counted.current = rootPath;
        setCount({ rootPath, value: value ?? 0, readAt });
      },
      // Unread, the badge counts the asks alone, as before the first read; For you says the read failed.
      (error: unknown) => reportWebviewError('unhandledrejection', error),
    );
    return () => {
      current = false;
    };
  }, [rootPath, folderStamp, turnEnds, stamp, answering]);
  return asks + cutOff + pulls + sessions + (count && count.rootPath === rootPath ? Math.max(0, count.value - answeredSince(turns.values(), count.readAt)) : 0);
}
