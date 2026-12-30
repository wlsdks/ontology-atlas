import { useEffect, useRef, useSyncExternalStore } from 'react';

import { heldFolderOf, useLocalVault } from '@/entities/vault-session';
import { useGitLook } from '@/shared/lib/open-vault/git-look';
import { startedWorkChanges } from '@/shared/lib/started-work/tauri-started-work-link';
import type { AgentStanding } from '@/shared/contract/task-asks';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

import { changesOf, createChangesReader, WRITING_REST_MS, type ChangesQuestion, type TaskChangesRead } from '../../model/work/changes-reader';
import type { Monitor, WorkRow } from '@/widgets/work-monitor';

/** This page's one reader: leaving Work and coming back finds the last answer. */
const reader = createChangesReader(startedWorkChanges, Date.now);

/** Heard of every project's agent, where the list and the file notices tell of the project in front alone. */
const heardOf = (standing: AgentStanding | undefined) => (standing ? `${standing.stands} ${standing.turnEndedAt ?? ''}` : '');

/**
 * What each task changed, for the list, the title bar and the panel alike, in the open repository and in `beside`. Asked as Work opens, a task of another one is chosen, an
 * agent's state changes, a folder goes or comes back or the window comes back, and a rest after files were written in a task's folder. Each look at
 * Git asks too, once a minute, for a computer whose file notices are off.
 */
export function useTaskChanges(monitor: Monitor, rows: readonly WorkRow[], beside: string, standings: Readonly<Record<string, AgentStanding>>): (task: StartedTask) => TaskChangesRead | null {
  const state = useSyncExternalStore(reader.subscribe, reader.read, reader.read);
  const { manifest } = useLocalVault('manifest');
  const look = useGitLook();
  const at = heldFolderOf(manifest)?.identity ?? null;
  const { visible, reading, root, worktrees, pulse } = monitor;

  const tasks = rows.flatMap((row) => (row.kind === 'task' ? [row] : []));
  const asks = visible && !reading && tasks.length > 0;
  const question: ChangesQuestion = { repositories: [...new Set([root, beside])], map: at && { ...at, look } };
  const agents = tasks.map(({ key, task, session }) => `${key} ${task.phase.is} ${task.place?.is ?? ''} ${task.terminals.filter(({ isRunning }) => isRunning).length} ${session?.agent.state ?? ''} ${task.terminals.map(({ id }) => heardOf(standings[id])).join(' ')}`).sort().join('\n');
  const folders = new Set(tasks.map(({ task }) => task.folder));
  const written = worktrees.flatMap(({ id, path }) => (folders.has(path) ? [`${id} ${pulse?.[id]?.lastChangeAtMs ?? ''}`] : [])).join('\n');

  const newest = useLatestRef(question);
  useEffect(() => {
    if (asks) reader.want(newest.current);
  }, [asks, newest, root, beside, agents, at, look]);
  const writtenBefore = useRef(written);
  useEffect(() => {
    if (writtenBefore.current === written) return;
    writtenBefore.current = written;
    if (asks) reader.want(newest.current, WRITING_REST_MS);
  }, [asks, newest, written]);
  useEffect(() => {
    if (!asks) return undefined;
    return () => reader.stop();
  }, [asks]);

  return (task) => changesOf(state, task, root);
}
