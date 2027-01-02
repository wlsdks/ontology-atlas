/** What the tool itself says, asked in the person's own shell. */
export type SignIn =
  /** `address` is null where the tool names none, as Codex. */
  | { is: 'signedIn'; address: string | null }
  /** The tool uses this setting before any sign-in, so its name stands in the address's place. Null where the tool names none. */
  | { is: 'key'; name: string | null }
  | { is: 'signedOut' }
  /** A Claude Code before 2.1.317, whose question can lose a sign-in, or one whose version could not be read. */
  | { is: 'notAsked' }
  /**
   * An alias, a function or a script of the person's names an account's folder itself, perhaps by the project.
   * `address` is who the tool then named, null where it was not asked: never this row's account.
   */
  | { is: 'shellDecides'; address: string | null }
  /** The tool ended without an answer Atlas can read. Never say signed out. */
  | { is: 'unclear' };

export type SignInAnswer =
  /** Not a Mac, or not the app. */
  | { is: 'notSupportedHere' }
  /** The person's shell set-up files did not come to an end within a minute. The tool was not asked. */
  | { is: 'noShell' }
  /** The shell does not find the command. */
  | { is: 'noProgram' }
  /** `path` is null where the shell opens an alias or a function of the person's. An account of the list opens past those. */
  | { is: 'program'; path: string | null; version: string | null; signIn: SignIn };

/** `computer` is the terminal's own account, for which Atlas sets nothing. Any other is a UUID. */
export type AccountId = string;
export const terminalAccount: AccountId = 'computer';

/** Why nothing was changed or told. */
export type AccountRefusal =
  | { is: 'notSupportedHere' }
  /** The person did not give Atlas the project's folder. */
  | { is: 'notGranted' }
  | { is: 'notListed' }
  | { is: 'folderGone' }
  /** On the list already, as `account`. */
  | { is: 'listed'; account: AccountId }
  | { is: 'notSignedIn' }
  /** The tool did not say who is signed in there: no answer, a key it uses first, or a version Atlas does not ask. */
  | { is: 'notKnown' }
  /** Claude Code before 2.1.317, whose question can lose a sign-in. */
  | { is: 'tooOld' }
  /** The person's search path has no program `claude`; an alias is none. The terminal's own account may still open. */
  | { is: 'noProgram' }
  /**
   * Claude Code uses this before the sign-in. A variable's name, or `apiKeyHelper` for that entry of the settings;
   * null where it names none. The other way round, no refusal does not say who pays: it names no key of a project's `env`.
   */
  | { is: 'keyUsed'; name: string | null }
  /** The `claude` on the search path is a script that names a folder itself. The terminal's own account still opens. */
  | { is: 'shellDecides' }
  /** Another account is signed in than the list has. Either is null where the tool names no address. */
  | { is: 'otherAccount'; listed: string | null; now: string | null }
  /** The tool names another address since than the one that was `shown`. Null where it names none now. */
  | { is: 'signInChanged'; now: string | null }
  /** The folder does not hold the task's conversation, so the task does not go on with it. */
  | { is: 'noConversation' }
  | { is: 'inUse'; count: number }
  | { is: 'tooMany'; most: number }
  | { is: 'nameEmpty' }
  /** Never show an empty list then: a project's account is not known. Adding an account replaces a `damaged` one. */
  | { is: 'listLost'; why: 'damaged' | 'writtenByNewerAtlas' | 'unreadable' }
  | { is: 'notKept'; reason: string };

export type AccountTold<T> = { is: 'done'; value: T } | { is: 'refused'; why: AccountRefusal };

export type SignInSeen = SignInAnswer & {
  /** The address last accepted, where the tool names another one now. `accept` takes the new one. */
  before: string | null;
  /** The account of the list that has this address already: a folder that was found is then no new account. */
  sameAs: AccountId | null;
};

export interface UsageLimit {
  /** May pass 100. */
  percent: number;
  /** Milliseconds since 1970, as every time here. */
  resetsAt: number;
}

export interface UsageFigures {
  fiveHour: UsageLimit | null;
  weekly: UsageLimit | null;
  readAt: number;
}

/** How much of an account's plan is used, as Claude Code said last in a terminal Atlas opened. */
export type AccountUsage =
  /**
   * A window that started anew since is null; one of the two is there. `readAt` is when Claude Code last
   * had an answer with them, which may be days ago.
   */
  | ({ is: 'figures' } & UsageFigures)
  /** No answer came yet, or both windows started anew since the last one. */
  | { is: 'afterAnswer' }
  /** An answer came without a figure: another plan, a key, or a status line of the person's that Atlas leaves alone. */
  | { is: 'notGiven' };

export interface AccountRow {
  id: AccountId;
  /** Null for the terminal's own account until the person names it. */
  name: string | null;
  /** Null for the terminal's own account. */
  folder: string | null;
  /** The address last accepted, to show while the tool is asked. Null while `shellDecides`. */
  address: string | null;
  /** What the last `whoIsSignedIn` of this account said. False before one. */
  shellDecides: boolean;
  /** The tool said last that nobody is signed in, so the figures belong to nobody who is here. */
  isSignedOut: boolean;
  folderIsThere: boolean;
  opensNewTasks: boolean;
  /** The folders of the projects that have this account for their own. */
  usedIn: string[];
  usage: AccountUsage;
  /** As told last, with each window that started anew since. */
  lastTold: UsageFigures | null;
}

/** What a new task of a project opens on. */
export type ChosenAccount =
  /** `isOwn`: the project's own, not the one of new tasks everywhere. */
  | { is: 'account'; id: AccountId; isOwn: boolean }
  /** The project's own account left the list. Start stays off until the person picks one. */
  | { is: 'notListed' };

export interface AccountList {
  /** The terminal's own account first. */
  accounts: AccountRow[];
  /** Null when no project was asked about. */
  chosen: ChosenAccount | null;
}

export interface FoundFolder {
  /** What `whoIsSignedIn` and `add` take, for this run of Atlas. */
  id: AccountId;
  folder: string;
  /** It stands where another app keeps its accounts, so that app may change or delete it. */
  isAnotherApps: boolean;
}

/** A call rejects only when the app itself fails; every refusal is an answer. */
export interface AgentAccountsLink {
  /**
   * Call it only when a person looks. An answer is shared for a minute, so calling again costs
   * nothing, and one question runs at a time. `account` counts for Claude Code only; without it, it is the one new
   * tasks and new chats open on.
   *
   * Null after 20 seconds without an answer. The tool is still asked: call again to wait for it.
   *
   * With `afresh` no answer from before is given. Only after the person signed in or out, pressed to
   * check, or where figures came that are newer than the answer, at most once a minute. It waits for a question that runs, so after a null call again without it.
   * `pressed` is the same for what a person asked for themselves: it also goes past a question that hangs, a minute after
   * that began, and leaves its process behind. A screen that asks by itself never says so.
   */
  whoIsSignedIn(
    tool: 'claude' | 'codex',
    account?: AccountId,
    how?: { afresh?: boolean; pressed?: boolean },
  ): Promise<SignInSeen | { is: 'refused'; why: AccountRefusal } | null>;
  /**
   * Each call reads the usage anew and asks no tool, so a screen that shows it may call again.
   * With the folder of a project, also what its new tasks open on.
   */
  list(repositoryPath?: string): Promise<AccountTold<AccountList>>;
  /** The folders where an account may be signed in. Show only those of which `whoIsSignedIn` says so. */
  find(): Promise<AccountTold<FoundFolder[]>>;
  /** Opens the system's folder picker, titled `dialogTitle`. Null when the person chose nothing. */
  chooseFolder(dialogTitle: string): Promise<AccountTold<FoundFolder> | null>;
  /**
   * Named by its address until it is renamed. Atlas writes nothing in the folder. `shown` is the address the person saw
   * beside it, and no other is added; left out where they saw none.
   */
  add(found: AccountId, shown?: string): Promise<AccountTold<AccountId>>;
  /** An empty name takes the terminal's own account back to having none; for any other it is `nameEmpty`. */
  rename(account: AccountId, name: string): Promise<AccountTold<null>>;
  /** Takes `shown`, the address the person saw, for this account's. `signInChanged` where the tool named another since. */
  accept(account: AccountId, shown: string): Promise<AccountTold<null>>;
  openNewTasksOn(account: AccountId): Promise<AccountTold<null>>;
  /** For the project's new tasks. The tasks it has keep their account. */
  useInProject(account: AccountId, repositoryPath: string): Promise<AccountTold<null>>;
  /** `inUse` while a program of a task runs on it. New tasks open on the terminal's account where they opened on this one. */
  takeOff(account: AccountId): Promise<AccountTold<null>>;
  /** Undoes `takeOff`, until Atlas quits. */
  putBack(account: AccountId): Promise<AccountTold<null>>;
  /** Names the folder of an account again, in the system's picker. Null when the person chose nothing. */
  repick(account: AccountId, dialogTitle: string): Promise<AccountTold<null> | null>;
  showFolder(account: AccountId): Promise<AccountTold<null>>;
}
