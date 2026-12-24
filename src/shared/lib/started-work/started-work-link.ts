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
  | { is: 'noCommit' }
  /** `free` is a name like it that is free. */
  | { is: 'nameTaken'; free: string }
  /** Git takes no branch of this name. */
  | { is: 'nameInvalid' }
  | { is: 'tooLong'; most: number; count: number }
  /** The same words are being started in the same repository: a second press. */
  | { is: 'alreadyStarting' }
  | { is: 'tooManyTerminals'; most: number }
  /** No task of this run of Atlas has this id. */
  | { is: 'unknown' }
  /** Its folder or its agent is being started. */
  | { is: 'busy' }
  /** Claude Code still runs in one of its terminals, paused or not. */
  | { is: 'agentRuns' }
  /** A task is taken off only once its terminals have ended. */
  | { is: 'terminalsRun' }
  /** Git lists no such folder any more. */
  | { is: 'folderGone' }
  /** The system started no terminal; `reason` is its own, in English. */
  | { is: 'noTerminal'; reason: string }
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

/** What Claude Code does in its terminal. Words a row and decides nothing: a program can forge it. */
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

export interface StartedTask {
  id: string;
  /** The top of the repository it was started in. */
  repository: string;
  /** The first line of what was typed. */
  title: string;
  branch: string;
  /** Spelled as `git worktree list` gives it, so it equals Monitor's path of the same worktree. */
  folder: string;
  /** The commit the branch began at. */
  commit: string;
  startedAt: number;
  phase:
    | { is: 'making' }
    | { is: 'ready' }
    /** The start failed and this is still on the disk. */
    | { is: 'failed'; left: LeftBehind };
  /** The repository's own set-up did not end well, with its last lines; the folder is good. */
  setUp: { ended: 'failed' | 'timedOut'; said: string[] } | null;
  /** In the order they were opened. A plain shell that ended is gone; an agent's terminal stays, with what it last showed. */
  terminals: TaskTerminal[];
  /** Whether Continue would start an agent now. */
  canContinue: boolean;
  /** Whether the first message is still held, to be sent if no conversation began yet. */
  holdsMessage: boolean;
}

export type StartAnswer =
  /** Its terminal is open. Whether Claude Code was found there, the list says a moment later. */
  | { is: 'started'; task: StartedTask }
  /** Folder and branch are ready, and `continueTask` starts the agent in them. */
  | {
      is: 'withoutAgent';
      task: StartedTask;
      why: { is: 'tooManyTerminals'; most: number } | { is: 'noTerminal'; reason: string };
    }
  | { is: 'refused'; why: StartedWorkRefusal }
  /** Git made no folder. `said` is the end of what it printed. */
  | { is: 'failed'; said: string[]; timedOut: boolean; left: LeftBehind };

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
 * Work started from a sentence, held by Rust until Atlas quits. A call rejects only when the app itself
 * fails; every refusal is an answer.
 */
export interface StartedWorkLink {
  /** Writes nothing, and is quick enough to ask at every pause in typing. */
  preview(request: StartRequest): Promise<StartPreview>;
  /** Answers after the repository's own set-up, two minutes at most; `list` holds a row meanwhile. */
  start(request: StartRequest, size: TerminalSize): Promise<StartAnswer>;
  list(): Promise<Told<StartedTask[]>>;
  /** Claude Code in a new terminal: its conversation, or the first message where none began. The terminal's id. */
  continueTask(task: string, size: TerminalSize): Promise<Told<string>>;
  /** The person's own shell in the task's folder. The terminal's id. */
  openTerminal(task: string, size: TerminalSize): Promise<Told<string>>;
  /** Ends its terminals and keeps folder and branch. How many programs still run; null when the system did not say. */
  end(task: string): Promise<Told<number | null>>;
  /** Forgets the task and its message; folder and branch stay. There is no way to put it back. */
  takeOff(task: string): Promise<Told<null>>;
}
