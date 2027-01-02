import type { ChosenPlace, ChosenStart, SettingName, SettingsFile } from '@/shared/contract/new-tasks';
import type { AccountId, AccountRefusal } from '@/shared/lib/agent-accounts/agent-accounts-link';

import type { AgentCommand } from './task-agents';

/** Times are milliseconds since 1970; folders are absolute paths; a branch is its plain name. */

/** A new ticket with what the person typed, or one that nobody has taken yet. */
export type TicketOfStart = { is: 'written'; asked: string } | { is: 'taken'; number: string; /** Any folder of the repository that holds it. */ repository: string };

/** Where the new branch begins: the chosen branch, else the one Monitor compares with, as this computer last fetched it. */
export interface StartingPoint {
  /** As Git shows it: `origin/main`, `main`, or a short commit id where no branch is checked out. */
  name: string;
  isRemote: boolean;
  commit: string;
  committedAt: number;
  /** Null where no fetch of it is recorded: its age is unknown, not zero. */
  fetchedAt: number | null;
}

/** `branch`, the chosen starting point, is not in the repository, so the task starts from `base`. */
export interface BaseGone {
  branch: string;
  base: string;
}

/** Which rules one task reads: those of its folder, or a version the person saved. */
export type ChosenRules = { kind: 'folder' } | { kind: 'version'; number: number };

/** Why a saved version of the rules could not be used, so that nothing was started. */
export type RulesUnusable =
  /** It was deleted. */
  | 'gone'
  | 'damaged'
  | 'writtenByNewerAtlas'
  | 'unreadable'
  /** A link stands where the copy would lie, or on the way there. */
  | 'throughLink'
  /** The repository has files of its own there. */
  | 'placeTaken'
  /** Another agent still reads a copy there. */
  | 'placeInUse'
  /** Somebody wrote in the copy of an earlier run, so it stays. A task may say so as its agent ends. */
  | 'copyChanged'
  /** Settings of the person or the project could not be read, so it is not known what the agent may not read. */
  | 'settingsUnread'
  | 'noRoom'
  | 'notWritten'
  /** What the person's shell opens for `claude` may not take them: an alias, a function, another program, an older version, or one on another account's folder. */
  | 'otherProgram';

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
  /**
   * No new folder can be made in the chosen one: it is gone, its disk is not there, it is a link now or may not
   * be written in. With `inside` it lies in that repository, which does not ignore it.
   */
  | { is: 'placeUnusable'; folder: string; inside: string | null }
  /** The id is of no folder picked for this project since Atlas was opened. Have it picked again. */
  | { is: 'placeNotPicked' }
  | { is: 'noCommit' }
  /** `free` is a name like it that is free. */
  | { is: 'nameTaken'; free: string }
  /** Git takes no branch of this name. */
  | { is: 'nameInvalid' }
  /** The branch to go on with is not in the repository. */
  | { is: 'branchGone' }
  /** It is checked out in `folder`, the project's main checkout or the open folder itself. */
  | { is: 'branchOpenHere'; folder: string }
  /** `task` on the list works in the worktree of this branch. */
  | { is: 'branchHasTask'; task: string }
  | { is: 'tooLong'; most: number; count: number }
  /** Another box is starting the same words in the same repository. */
  | { is: 'alreadyStarting' }
  | { is: 'tooManyTerminals'; most: number }
  /** No task of this run of Atlas has this id any more. */
  | { is: 'unknown' }
  /** Its folder or its agent is being started. */
  | { is: 'busy' }
  /** Claude Code still runs in one of its terminals, paused or not. */
  | { is: 'agentRuns' }
  /** Its conversation is open in another app, and two agents would write into one. */
  | { is: 'runsElsewhere' }
  /** A task is taken off only once its terminals have ended. */
  | { is: 'terminalsRun' }
  /** Git holds files of its folder still, which only bringing them back or the list can reach. */
  | { is: 'holdsFiles' }
  /** Git lists no such folder any more. */
  | { is: 'folderGone' }
  /** See `FolderPlace`: `moved`, `notItsCheckout`, `unfinished`, `unknown`. */
  | { is: 'folderMoved'; to: string }
  | { is: 'folderReplaced' }
  | { is: 'folderUnfinished' }
  | { is: 'folderUnknown' }
  /** The account of Claude Code does not open, so nothing was started: `folderGone`, `noConversation`, `notListed`, `listLost`, or what the check before a start found, as in `TaskAccount.check`. */
  | { is: 'account'; why: AccountRefusal }
  /** The task reads a saved version of the rules, and it could not be used. */
  | { is: 'rules'; version: number; why: RulesUnusable }
  /** The kept line of the work could not be removed, so the work stays listed. */
  | { is: 'lineStays'; reason: string }
  /** The disk did not take the change, so nothing changed. */
  | { is: 'notSaved' }
  /** The system started no terminal; `reason` is its own, in English. */
  | { is: 'noTerminal'; reason: string }
  /** `file` stands for the agent, and Atlas can start nothing from it. */
  | { is: 'unknownProgramFile'; file: string }
  /** Atlas starts no agent of this name, or the person's shell knows no program of it. */
  | { is: 'noSuchAgent' }
  /** The person ended the task before its agent opened. */
  | { is: 'ended' }
  | { is: 'quitting' };

/**
 * What Start makes first. `followingBranchAndWorktree`: a branch here that follows the one of the remote.
 * `nothing`: the branch has a worktree no task works in, and the task goes on there.
 */
export type Makes = 'branchAndWorktree' | 'followingBranchAndWorktree' | 'worktree' | 'nothing';

/** `problem` is why Start would refuse this text or this name; the rest is shown all the same. */
export type StartPreview =
  | {
      is: 'would';
      /** The branch Start makes when it is given back as `branch`; what the person typed where that has a problem. */
      branch: string;
      folder: string;
      /** Where a new branch begins, or the newest commit of one that is there. */
      from: StartingPoint;
      makes: Makes;
      /** Changed or new files in the worktree the task would go on in. Null where one is made, or Git took too long. */
      uncommitted: number | null;
      /** The chosen starting point is not in the repository, so the task starts from `from`. */
      baseGone: BaseGone | null;
      /** While it is not `read`, nothing that was kept for new tasks counts. */
      settingsFile: SettingsFile;
      /** The kept settings of this project that are damaged alone. Each counts as not kept, and the others hold. */
      unreadable: SettingName[];
      /** Whether the new folder misses files Git ignores; `unknown` when Git took too long to say. */
      leftOut: 'ignoredFiles' | 'nothing' | 'unknown';
      /**
       * The sentence `start` puts behind the message when `asksReport` is true; Settings says so, and turns it off.
       * Null for an empty message and for a command such as `/review`.
       */
      reportRequest: string | null;
      /** The person's shell found no Claude Code when it was asked last. Start asks anew, so it can still be pressed. */
      agentMissing: boolean;
      problem: StartedWorkRefusal | null;
    }
  | { is: 'refused'; why: StartedWorkRefusal };

export type PlannedStart = Extract<StartPreview, { is: 'would' }>;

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
  /** What the shell opens for `claude` may not take the task's version of the rules, so nothing was started. */
  | { is: 'takesNoOtherRules' }
  /** It ended and the person's shell is there. `status` 1 is also a No to "Trust this folder?". */
  | { is: 'ended'; status: number };

/** An agent other than Claude Code. Atlas opens it in the terminal and hears of it only what that draws. */
export interface OtherAgent {
  id: string;
  name: string;
  /** It says by itself as it ends and asks. Else the person looks. */
  tellsByItself: boolean;
  /** How its newest terminal was opened in this run of Atlas; without words, the person writes there what to do. */
  opened: { at: number; hasWords: boolean } | null;
}

/** Read from what the agent draws, so a program it runs can forge it: it words a row and decides nothing. */
export interface ToldByAgent {
  /** Null where it says nothing, which is neither at work nor done. `waits` does not say for what. */
  state: 'idle' | 'working' | 'done' | 'waitsForLeave' | 'waitsForAnswer' | 'waitsForSignIn' | 'waits' | 'failed' | null;
  since: number | null;
  /** When its terminal last drew anything. */
  drewAt: number | null;
}

export interface TaskTerminal {
  /** What `terminalLink` takes. */
  id: string;
  kind: 'shell' | 'agent';
  isRunning: boolean;
  /** Null in a plain shell. Its last value stays once the terminal has ended. */
  agent: TaskAgent | null;
  /** Null of Claude Code, whose own reports tell more, and in a plain shell. */
  told: ToldByAgent | null;
}

/** `stopped`: by the person's End. `busy`: another change of this repository did not end in time, and nothing was begun. */
export type SetUpEnd = 'failed' | 'timedOut' | 'stopped' | 'busy';

/** Where a work's folder stands now, as Git and the disk say it. Only `there` can be continued. */
export type FolderPlace =
  | { is: 'there' }
  /** Not on the disk. `branchIsThere`: the branch with its commits is still in the repository. */
  | { is: 'gone'; branchIsThere: boolean }
  /** Git lists the work's branch in a worktree at `to`. Claude Code would not find its conversation there. */
  | { is: 'moved'; to: string }
  /** Something else stands at the folder's path, or Git does not list it any more. */
  | { is: 'notItsCheckout' }
  /** Atlas or the computer ended while Git wrote the files. */
  | { is: 'unfinished' }
  /** Git's list could not be read whole, or holds a worktree that may be this one. Never say it is gone. */
  | { is: 'unknown' }
  /** The repository was moved or removed, or its disk is not there. Nothing is known of the folder. */
  | { is: 'repositoryNotFound' }
  /** The person took the repository off Atlas's folders, so nothing is asked about it. */
  | { is: 'notGranted' };

/** A kept line that cannot be shown. The work's folder and branch are as they were. */
export interface LostLine {
  /** `takeOff` with it removes a damaged one. Null where no line could be looked for. */
  id: string | null;
  /** `writtenByNewerAtlas`: kept for that Atlas, and `takeOff` refuses it. `unreadable`: the system did not hand it over. */
  why: 'damaged' | 'writtenByNewerAtlas' | 'unreadable';
}

export interface TaskAccount {
  id: string;
  /** As the list of accounts has it, or had it last. */
  name: string;
  folder: string;
  /** Without its folder there is no Continue: the conversation is in it. `repickAccount` names it again. */
  folderIsThere: boolean;
  /**
   * `notSeen`: none is known to have begun. `removed`: Claude Code has it no more, and Continue begins a new
   * one. `otherFolder`: this folder was made after the task began, so there is no Continue.
   */
  conversation: 'there' | 'notSeen' | 'removed' | 'otherFolder';
  /**
   * Before each start and Continue Claude Code is asked, in the task's folder, whose account opens. `running`: it
   * is asked now, 30 seconds at most, and `end` stops it. `refused`: nothing was started, and `continueTask`
   * tries again. Null once an agent was opened, and before the first try.
   */
  check: { is: 'running' } | { is: 'refused'; why: AccountRefusal } | null;
}

export interface StartedTask {
  /** The id its box was opened with. Where an older build kept none of it, a restart of Atlas names the work by its first conversation. */
  id: string;
  /** The word that starts its agent in a terminal: `claude`, `codex`. It is the work's for good. */
  program: string;
  /** The id of its Claude Code session. Continue may go over to a second one, and back once the first is found. */
  session: string;
  /** The top of the repository it was started in. */
  repository: string;
  /** The first line of what was typed; after a restart its first sentence, 80 characters at most, secrets masked. */
  title: string;
  /** The name the person gave the work, secrets masked. */
  name: string | null;
  branch: string;
  /** Spelled as `git worktree list` gives it, so it equals Monitor's path of the same worktree. */
  folder: string;
  /** The account of Claude Code it runs on for good. Null for the terminal's own. */
  account: TaskAccount | null;
  /** The model that was picked for it, as `--model` takes it. Null leaves it to the person's own settings. */
  model: string | null;
  /** The saved version of the rules it reads at every start; `refused` says why the last start began nothing. Null for its folder's own. */
  rules: { version: number; refused: RulesUnusable | null } | null;
  /** The commit the branch began at. Null after a restart where Git's history of the branch no longer has it. */
  commit: string | null;
  /** The task started from `base`, as `branch` was not there. Null after a restart too. */
  baseGone: BaseGone | null;
  startedAt: number;
  phase:
    | { is: 'making' }
    | { is: 'ready' }
    /** Git made no folder. `said` is the end of what it printed. The row stays until it is taken off or started again. */
    | { is: 'failed'; ended: SetUpEnd; said: string[]; left: LeftBehind };
  /**
   * Null for a work this run of Atlas started. `noAgentOpened`: Atlas was closed first, so the message was never
   * sent and the set-up may be unfinished; Continue then opens Claude Code for the first time.
   */
  fromEarlierRun: 'agentOpened' | 'noAgentOpened' | null;
  /** Null until Git made a folder; the list has always looked. */
  place: FolderPlace | null;
  /**
   * A person cleared the folder away at `at`, and `files` changed or new files of it are held in Git. With `place`
   * at `there` the folder stands again and those files do not. `name` is what Git holds them under. Null while
   * nothing of the folder is held.
   */
  tidied: { at: number; files: number; name: string } | null;
  /** Whether the work is listed again after a restart of Atlas. */
  isKept: boolean;
  /** What earlier failed tries of the same box made and could not clear away; each names something. */
  leftBefore: LeftBehind[];
  /** The repository's own set-up did not end well, with its last lines; the folder is good. */
  setUp: { ended: SetUpEnd; said: string[] } | null;
  /**
   * Its agent was open as an earlier run of Atlas ended, and nobody went on with the task or let it be since: `atWork`
   * in the middle of a turn. Null for every other.
   */
  cutOff: 'atWork' | 'atRest' | null;
  /** In the order they were opened. A plain shell that ended is gone; an agent's terminal stays, with what it last showed. */
  terminals: TaskTerminal[];
  /**
   * The work's conversation that `session` is not, where it has two: `claude --resume <session>` in the
   * folder opens it. Without `hasBegun` it may be empty; that is known only of this run of Atlas.
   */
  otherConversation: { session: string; hasBegun: boolean } | null;
  /** The person asked for a terminal alone, and no agent was opened since. */
  isWithoutAgent: boolean;
  /** Whom it was given to for good; null for Claude Code. */
  otherAgent: OtherAgent | null;
  /** Whether Continue would start an agent now. */
  canContinue: boolean;
  /** Whether Continue would send the first message: only while it is known that it never was. */
  holdsMessage: boolean;
  /**
   * Continue opened Claude Code without the first message, since that may have been sent, and Claude
   * Code did not go on with the task's first conversation.
   */
  conversationNotFound: boolean;
  /**
   * The whole first message where Atlas sends it no more by itself: of a failed start, to fill the box
   * again, and until a conversation is known to have begun, where none was found or no agent runs any
   * more. It may have been sent then. Else null.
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
      why:
        | { is: 'tooManyTerminals'; most: number }
        | { is: 'noTerminal'; reason: string }
        | { is: 'unknownProgramFile'; file: string }
        | { is: 'account'; why: AccountRefusal }
        | { is: 'ended' }
        /** The folder is not the one that was made for the task, or Git did not say; `continueTask` looks again. */
        | Extract<StartedWorkRefusal, { is: 'notGranted' | 'noRepository' | 'folderGone' | 'folderMoved' | 'folderReplaced' | 'folderUnfinished' | 'folderUnknown' | 'rules' }>;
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
  /** Whether the preview's `reportRequest` is shown and goes with the message. It counts for the length. */
  asksReport?: boolean;
  /** The ticket of the task, before the agent opens. Left out, it gets none. */
  ticket?: TicketOfStart;
  /** The account the box shows, so that no other opens. Left out, the project's own opens, else the one of new tasks. */
  account?: AccountId;
  /** What the person picked for this task alone. Left out, what the project keeps counts. */
  startsFrom?: ChosenStart;
  place?: ChosenPlace;
  /** The full name of a branch that is there, `refs/heads/fix` or `refs/remotes/origin/fix`, to go on with; `branch` then says nothing. */
  goesOnWith?: string;
  /** The person's shell opens and no agent: `message` names the branch and is given to nobody. */
  opensTerminalOnly?: boolean;
  /** An agent other than Claude Code, by the id `newTaskAgents` gives. */
  otherAgent?: string;
  /** Who works on it; Claude Code where it is left out. */
  agent?: AgentCommand;
  model?: string;
  /** Left out, the usual ones of the model count. */
  rules?: ChosenRules;
}

/** A folder the person picked. `id` stands for it in `ChosenPlace`, for this project and until Atlas is closed. */
export interface PickedPlace {
  id: string;
  folder: string;
}

/**
 * Work started from a sentence, held by Rust. After a restart of Atlas each kept work is listed as `ready`
 * without a terminal. A call rejects only when the app itself fails; every refusal is an answer.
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
  /** The kept lines that could not be read, and so are not in `list`. */
  lost(): Promise<Told<LostLine[]>>;
  /** One line of 80 characters at most, else `tooLong`; an empty name takes it away. */
  rename(task: string, name: string): Promise<Told<null>>;
  /**
   * Claude Code in a new terminal: its conversation, else a new one, with the first message only where `holdsMessage`.
   * A `message` that is not empty goes into that conversation as the next one, and into no new one.
   * The terminal's id. On an account of the list the row's `check` comes first. `withTheFoldersRules` gives up
   * the task's version of the rules for good.
   */
  continueTask(task: string, message: string, size: TerminalSize, withTheFoldersRules?: true): Promise<Told<string>>;
  /** The person's own shell in the task's folder. The terminal's id. */
  openTerminal(task: string, size: TerminalSize): Promise<Told<string>>;
  /**
   * Ends its terminals and keeps folder and branch. While it is being started that breaks off: what
   * Git has not finished is cleared and the row fails; a finished folder stays, without an agent.
   */
  end(task: string): Promise<Told<EndAnswer>>;
  /**
   * Opens the system's folder picker, titled `dialogTitle`, for the account of a task whose folder was
   * moved. The folder must hold the task's conversation. Null when the person chose nothing.
   */
  repickAccount(task: string, dialogTitle: string): Promise<Told<null> | null>;
  /** Removes its kept line, so no restart lists it, while the row can still be put back. */
  setAside(task: string): Promise<Told<null>>;
  /** Writes the line that `setAside` removed. */
  putBack(task: string): Promise<Told<null>>;
  /** Forgets the task, its message and its kept line; folder and branch stay. There is no way to put it back. */
  takeOff(task: string): Promise<Told<null>>;
}
