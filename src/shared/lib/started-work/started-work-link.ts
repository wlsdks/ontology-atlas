import type { AskedMap, StartedWorkChangesOutput } from '@/shared/contract/work-changes';
import type { Reply } from '@/shared/lib/atlas-client/call';

/** Times are milliseconds since 1970; folders are absolute paths; a branch is its plain name. */

/** Where the new branch begins: the branch Monitor compares with, as this computer last fetched it. */
export interface StartingPoint {
  /** As Git shows it: `origin/main`, `main`, or a short commit id where no branch is checked out. */
  name: string;
  isRemote: boolean;
  commit: string;
  committedAt: number;
  /** Null where no fetch of it is recorded: its age is unknown, not zero. */
  fetchedAt: number | null;
}

/** Why nothing was made or changed. */
export type StartedWorkRefusal =
  /** Not a Mac, or not the app. */
  | { is: 'notSupportedHere' }
  | { is: 'notGranted' }
  /** The folder is in no repository, or Git did not answer about it. */
  | { is: 'noRepository' }
  /** Its `.git` names a repository that does not know this folder as a checkout of its own. */
  | { is: 'notItsCheckout' }
  /** The new folder would lie in the checkout of `repository`, which does not ignore it. */
  | { is: 'insideAnother'; repository: string }
  | { is: 'noCommit' }
  /** `free` is a name like it that is free. */
  | { is: 'nameTaken'; free: string }
  /** Git takes no branch of this name. */
  | { is: 'nameInvalid' }
  | { is: 'tooLong'; most: number; count: number }
  /** Another box is starting the same words in the same repository. */
  | { is: 'alreadyStarting' }
  | { is: 'tooManyTerminals'; most: number }
  /** No task has this id any more. */
  | { is: 'unknown' }
  /** Its folder or its agent is being started. */
  | { is: 'busy' }
  /** Claude Code still runs in one of its terminals, paused or not. */
  | { is: 'agentRuns' }
  /** A task is taken off only once its terminals have ended. */
  | { is: 'terminalsRun' }
  /** Git lists no such folder any more. */
  | { is: 'folderGone' }
  /** The disk did not take the change, so nothing changed. */
  | { is: 'notSaved' }
  /** The system started no terminal; `reason` is its own, in English. */
  | { is: 'noTerminal'; reason: string }
  /** The person ended the task before its agent opened. */
  | { is: 'ended' }
  | { is: 'quitting' };

/** `problem` is why Start would refuse this text or this name; the rest is shown all the same. */
export type StartPreview =
  | {
      is: 'would';
      /** The branch Start makes when it is given back as `branch`; what the person typed where that has a problem. */
      branch: string;
      folder: string;
      from: StartingPoint;
      /** Whether the new folder misses files Git ignores; `unknown` when Git took too long to say. */
      leftOut: 'ignoredFiles' | 'nothing' | 'unknown';
      problem: StartedWorkRefusal | null;
    }
  | { is: 'refused'; why: StartedWorkRefusal };

/** What a failed start made and could not clear away without force. Both null: nothing is left. */
export interface LeftBehind {
  folder: string | null;
  branch: string | null;
}

/** What Claude Code does in its terminal. A program can forge it, so nothing may start or be sent by it alone. */
export type TaskAgent =
  /** The person's shell is still reading its own files. */
  | { is: 'starting' }
  /** Also while it asks whether to trust the folder. */
  | { is: 'running' }
  /** Put aside with Ctrl+Z. */
  | { is: 'paused' }
  /** The person's shell knows no `claude`. */
  | { is: 'notFound' }
  /** It ended and the person's shell is there. `status` 1 is also a No to "Trust this folder?". */
  | { is: 'ended'; status: number };

export interface TaskTerminal {
  /** What `terminalLink` takes. */
  id: string;
  kind: 'shell' | 'claude';
  isRunning: boolean;
  /** Null in a plain shell. Its last value stays once the terminal has ended. */
  agent: TaskAgent | null;
}

/** `stopped`: by the person's End. `busy`: another change of this repository did not end in time, and nothing was begun. */
export type SetUpEnd = 'failed' | 'timedOut' | 'stopped' | 'busy';

export interface StartedTask {
  /** The id its box was opened with. */
  id: string;
  /** The id of its Claude Code session. Continue may go over to a second one, and back once the first is found. */
  session: string;
  /** The top of the repository it was started in. */
  repository: string;
  /** The first line of what was typed; of a task an earlier run started, the few words that were kept of it. */
  title: string;
  /** The name the person gave it. */
  name: string | null;
  branch: string;
  /** Spelled as `git worktree list` gives it, so it equals Monitor's path of the same worktree. */
  folder: string;
  /** The commit the branch began at; null when Git no longer says so. */
  commit: string | null;
  startedAt: number;
  phase:
    | { is: 'making' }
    | { is: 'ready' }
    /** Git made no folder. `said` is the end of what it printed. The row stays until it is taken off or started again. */
    | { is: 'failed'; ended: SetUpEnd; said: string[]; left: LeftBehind };
  /** What earlier failed tries of the same box made and could not clear away; each names something. */
  leftBefore: LeftBehind[];
  /** The repository's own set-up did not end well, with its last lines; the folder is good. */
  setUp: { ended: SetUpEnd; said: string[] } | null;
  /** In the order they were opened. A plain shell that ended is gone; an agent's terminal stays, with what it last showed. */
  terminals: TaskTerminal[];
  /** Whether Continue would start an agent now. */
  canContinue: boolean;
  /** Whether Continue would send the first message: only while it is known that it never was. */
  holdsMessage: boolean;
  /**
   * `notFound`: Continue opened Claude Code without the first message, since that may have been sent, and Claude
   * Code did not go on with the task's first conversation. `neverBegan`: an earlier Atlas ended before any agent
   * was opened, so the set-up may be unfinished and the message is gone.
   */
  conversation: 'usual' | 'notFound' | 'neverBegan';
  /**
   * The whole first message where Atlas sends it no more by itself: of a failed start, to fill the box
   * again, and of a conversation that was not found and is not known to have begun. Else null.
   */
  unsent: string | null;
}

export type StartAnswer =
  /** Its terminal is open. Whether Claude Code was found there, the list says a moment later. */
  | { is: 'started'; task: StartedTask }
  /** Folder and branch are ready, and `continueTask` starts the agent in them. */
  | {
      is: 'withoutAgent';
      task: StartedTask;
      why: { is: 'tooManyTerminals'; most: number } | { is: 'noTerminal'; reason: string } | { is: 'ended' };
    }
  /** This box was started before, as `task`, which may still be in the making. Nothing new was made. */
  | { is: 'alreadyStarted'; task: StartedTask }
  | { is: 'refused'; why: StartedWorkRefusal }
  /** The phase of `task` says why, and its row stays. */
  | { is: 'failed'; task: StartedTask };

export type EndAnswer =
  /** `stillRun` counts the programs that run on; null when the system did not say. */
  | { is: 'over'; stillRun: number | null }
  /** Its start is being broken off and its agent will not open; the list says when it is over. */
  | { is: 'stopping' };

export type Told<T> = { is: 'done'; value: T } | { is: 'refused'; why: StartedWorkRefusal };

export interface TerminalSize {
  cols: number;
  rows: number;
}

export interface StartRequest {
  /** Any folder of the repository the person works in. */
  repositoryPath: string;
  message: string;
  /** The name as it stands on the screen, made exactly so or refused. Null takes the proposed one, or the next free. */
  branch: string | null;
}

/**
 * Work started from a sentence, held by Rust. A task comes back after a restart, without its terminals. A call rejects only when the app itself
 * fails; every refusal is an answer.
 */
export interface StartedWorkLink {
  /** Writes nothing, and is quick enough to ask at every pause in typing. */
  preview(request: StartRequest): Promise<StartPreview>;
  /**
   * Answers after the repository's own set-up, two minutes at most; `list` holds a row meanwhile.
   * `box` is a UUID made when the box opens and kept for every press in it: it starts one task, and
   * starts again only what failed. Starting a failed row again takes its id.
   */
  start(box: string, request: StartRequest, size: TerminalSize): Promise<StartAnswer>;
  list(): Promise<Told<StartedTask[]>>;
  /** Claude Code in a new terminal: its conversation, else a new one, with the first message only where `holdsMessage`. The terminal's id. */
  continueTask(task: string, size: TerminalSize): Promise<Told<string>>;
  /** The person's own shell in the task's folder. The terminal's id. */
  openTerminal(task: string, size: TerminalSize): Promise<Told<string>>;
  /**
   * Ends its terminals and keeps folder and branch. While it is being started that breaks off: what
   * Git has not finished is cleared and the row fails; a finished folder stays, without an agent.
   */
  end(task: string): Promise<Told<EndAnswer>>;
  /** An empty name gives the task its own words back. */
  rename(task: string, name: string): Promise<Told<null>>;
  /** Forgets the task and its message; folder and branch stay. There is no way to put it back. */
  takeOff(task: string): Promise<Told<null>>;
  /**
   * What each task on the list changed since its branch began, from commits and the disk together. `map` is the
   * open folder that says what a file belongs to; null gives folders alone. Asked while Work shows, one ask after
   * another: a worktree nothing was written in is not compared again.
   */
  changes(repositoryPath: string, map: AskedMap | null): Promise<Reply<StartedWorkChangesOutput>>;
}
