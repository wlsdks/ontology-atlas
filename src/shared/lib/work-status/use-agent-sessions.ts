import { useEffect, useMemo, useRef, useState } from 'react';
import {
  readAgentSessions,
  setAgentSessionsRead,
  setSessionNamesRead,
  type AgentSessionRow,
  type AgentSessionsReadStatus,
} from './tauri-work-status';
import { deadline, pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { claudeVersions } from '@/shared/lib/claude-versions';
import { createSwitchedRead } from './late-read';

/** How often the visible screen asks; Rust decides whether an ask reads the list again or answers from its last one. */
export const SESSIONS_ASK_MS = 2000;
/** How long a hidden page keeps steps, names of programs and ports, as Rust keeps its own after the last ask. */
export const HIDDEN_KEEP_MS = 10_000;

/**
 * `off`: the person stopped the read. `pending` also covers an ask not answered yet. `late`: the last
 * ask had no answer in time, and `atlasFailed`: a switch or the ask did not get through Atlas itself.
 * Neither says anything of the program that lists the sessions.
 */
export type SessionListStatus = AgentSessionsReadStatus | 'off' | 'late' | 'atlasFailed';

export interface SessionListRead {
  rows: readonly AgentSessionRow[];
  /** The sessions of tasks Atlas started outside the repository, each with its task's id as `worktreeId`. */
  inTasks: readonly AgentSessionRow[];
  status: SessionListStatus;
  /** When the shown rows were answered, for since when a session says what it says; 0 before any. */
  readAtMs: number;
}

/**
 * Who hears of each answer and of a switch-off: Work status's memory of since when it has been
 * watching. A screen that keeps no such memory passes none. Pass one object for the hook's life.
 */
export interface SessionListWatch {
  noteAnswer(atMs: number): void;
  forget(): void;
}

/** What the screen holds: the rows of one repository. */
type HeldRead = { root: string | null } & SessionListRead;

const NO_ROWS: readonly AgentSessionRow[] = [];
/** Asks for the started tasks alone, where there is no repository to read. */
export const STARTED_TASKS_ALONE = '';
const NOT_ASKED: HeldRead = { root: null, rows: NO_ROWS, inTasks: NO_ROWS, status: 'pending', readAtMs: 0 };
const OFF: SessionListRead = { rows: NO_ROWS, inTasks: NO_ROWS, status: 'off', readAtMs: 0 };
const PENDING: SessionListRead = { rows: NO_ROWS, inTasks: NO_ROWS, status: 'pending', readAtMs: 0 };

/** The choice of names as sent, and whether it reached Rust. */
interface NamesSent {
  on: boolean;
  arrived: Promise<boolean>;
}
const sendNames = (on: boolean): NamesSent => ({ on, arrived: setSessionNamesRead(on).then(() => true, () => false) });

const withoutName = ({ name: _name, ...row }: AgentSessionRow): AgentSessionRow => row;

/** The row with no command, question or task of the session or its subagents, nor who wrote to it. */
const withoutSteps = ({ steps: _steps, heardFrom: _heardFrom, subagents, ...row }: AgentSessionRow): AgentSessionRow => ({
  ...row,
  ...(subagents && { subagents: { ...subagents, running: subagents.running.map(({ steps: _own, task: _task, ...run }) => run) } }),
});

/**
 * What each Claude Code session in the repository says of itself and how the read went, asked
 * while the screen is mounted and visible and the read is switched on; Work status and For you
 * both ask through it, and Rust runs the list only for an ask. Each ask sends the serial of the
 * answer held; an answer of that serial keeps the held object, so nothing downstream recomputes; a
 * hidden screen asks nothing and drops every step after `HIDDEN_KEEP_MS`, and each answer tells
 * `watch` the screen was watching. Switched off,
 * nothing is asked and Rust is told, so no program is started and the list it held is dropped,
 * here and in `watch`. With names off Rust is told too, again before each ask until it has heard it,
 * and no row handed on carries a name, whatever an answer holds. `steps` asks Rust for each session's steps too: only Running and a
 * ticket at work show them, so every other screen leaves it off and no session file is read for it.
 */
export function useAgentSessions(
  root: string | null,
  enabled: boolean,
  namesOn: boolean = true,
  watch?: SessionListWatch,
  steps = false,
): SessionListRead {
  const [read, setRead] = useState<HeldRead>(NOT_ASKED);
  const stepsRef = useRef(steps);
  useEffect(() => {
    stepsRef.current = steps;
  }, [steps]);

  useEffect(() => {
    if (enabled) return;
    void setAgentSessionsRead(false);
    watch?.forget();
  }, [enabled, watch]);

  const namesSent = useRef<NamesSent | null>(null);
  useEffect(() => {
    namesSent.current = sendNames(namesOn);
  }, [namesOn]);

  useEffect(() => {
    if (root === null || !enabled) return;
    let cancelled = false;
    /** Rust answers no ask before it hears "on". */
    const list = createSwitchedRead(() => setAgentSessionsRead(true), SESSIONS_ASK_MS);
    let timer: CancelDelay | undefined;
    let heldSerial: number | null = null;
    let forgetting: CancelDelay | undefined;
    let hiddenAtMs: number | null = null;
    const isForgotten = () => hiddenAtMs !== null && Date.now() - hiddenAtMs >= HIDDEN_KEEP_MS;
    /** An ask makes Rust read the names it was last told to, so a choice that was lost goes first. */
    const areNamesTold = async () => {
      const sent = namesSent.current;
      if (sent === null || (await sent.arrived)) return true;
      if (cancelled) return false;
      if (namesSent.current === sent) namesSent.current = sendNames(sent.on);
      return (await namesSent.current?.arrived) ?? false;
    };
    const ask = async () => {
      timer = undefined;
      if (document.visibilityState === 'visible') {
        const reply = await list.ask(async () => {
          if (!(await areNamesTold())) return 'unsent';
          return cancelled ? 'unwanted' : readAgentSessions(root === STARTED_TASKS_ALONE ? null : root, heldSerial, stepsRef.current);
        });
        if (cancelled || reply.kind === 'unwanted') return;
        if (reply.kind !== 'ok') {
          // The rows held stay, said to be from before; the next answer is read whole.
          heldSerial = null;
          const status = reply.kind === 'late' ? 'late' : 'atlasFailed';
          setRead((held) => ({ ...(held.root === root ? held : NOT_ASKED), root, status }));
        } else if (reply.value?.status === 'refused') {
          // It says nothing of the rows held: they stay, and the next answer is read whole.
          heldSerial = null;
          setRead((held) => (held.root === root && held.status === 'refused' ? held : { ...(held.root === root ? held : NOT_ASKED), root, status: 'refused' }));
        } else if (reply.value) {
          const answer = reply.value;
          const atMs = Date.now();
          watch?.noteAnswer(atMs);
          const { rows, inTasks = NO_ROWS } = answer;
          if (rows && answer.readSerial !== heldSerial) {
            // Asked before the page hid and answered long after: its steps would stay for the rest of the hide.
            const isLate = isForgotten();
            heldSerial = isLate ? null : answer.readSerial;
            for (const { model } of [...rows, ...inTasks]) claudeVersions.note(model);
            setRead({ root, rows: isLate ? rows.map(withoutSteps) : rows, inTasks: isLate ? inTasks.map(withoutSteps) : inTasks, status: answer.status, readAtMs: atMs });
          }
        }
      }
      timer = pollAgain(() => void ask(), SESSIONS_ASK_MS);
    };
    const forgetSteps = () => {
      heldSerial = null;
      setRead((held) => ({ ...held, rows: held.rows.map(withoutSteps), inTasks: held.inTasks.map(withoutSteps) }));
    };
    const onVisibility = () => {
      forgetting?.();
      if (document.visibilityState !== 'visible') {
        hiddenAtMs ??= Date.now();
        forgetting = deadline(forgetSteps, HIDDEN_KEEP_MS);
        return;
      }
      // A hidden page's timers may not have run.
      if (isForgotten()) forgetSteps();
      hiddenAtMs = null;
      // With no timer an ask is on its way already.
      if (timer === undefined) return;
      timer();
      void ask();
    };
    document.addEventListener('visibilitychange', onVisibility);
    void ask();
    return () => {
      cancelled = true;
      timer?.();
      forgetting?.();
      document.removeEventListener('visibilitychange', onVisibility);
      // A read switched on again starts from nothing, never from the rows of before.
      setRead(NOT_ASKED);
    };
  }, [root, enabled, watch]);

  const named = useMemo(() => (namesOn ? read : { ...read, rows: read.rows.map(withoutName), inTasks: read.inTasks.map(withoutName) }), [read, namesOn]);
  if (!enabled) return OFF;
  return read.root === root && root !== null ? named : PENDING;
}
