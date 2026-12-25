/** An agent's command line tool that signs a person in itself. */
export type SignInTool = 'claude' | 'codex';

/** What the tool itself says, asked in the person's own shell. */
export type SignIn =
  /** `address` is null where the tool names none, as Codex. */
  | { is: 'signedIn'; address: string | null }
  /** The tool uses this setting before any sign-in, so its name stands in the address's place. Null where the tool names none. */
  | { is: 'key'; name: string | null }
  | { is: 'signedOut' }
  /** A Claude Code before 2.1.317, whose question can lose a sign-in, or one whose version could not be read. */
  | { is: 'notAsked' }
  /** The tool ended without an answer Atlas can read. Never say signed out. */
  | { is: 'unclear' };

export type SignInAnswer =
  /** Not a Mac, or not the app. */
  | { is: 'notSupportedHere' }
  /** The person's shell set-up files did not come to an end within a minute. The tool was not asked. */
  | { is: 'noShell' }
  /** The shell does not find the command. */
  | { is: 'noProgram' }
  /** `path` is null where the shell opens an alias or a function of the person's. */
  | { is: 'program'; path: string | null; version: string | null; signIn: SignIn };

export interface AgentAccountsLink {
  /**
   * Call it only when a person looks. An answer is shared for a minute, so calling again costs
   * nothing, and one tool is asked at a time.
   *
   * Null after 20 seconds without an answer. The tool is still asked: call again to wait for it.
   */
  whoIsSignedIn: (tool: SignInTool) => Promise<SignInAnswer | null>;
}
