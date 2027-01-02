import type { ComesTo, GitAccountsNow } from "../../src/shared/contract/git-accounts";

export const comesTo = (more: Partial<ComesTo> = {}): ComesTo => ({ lines: [], address: null, needsAddress: false, isSignInUnused: false, ...more });

/** A person whom Git knows, in a repository without settings of its own, and no account saved. */
export const KIM_ALONE: GitAccountsNow = {
  defaultAccount: { name: "Kim", email: "me@example.com", file: "/Users/kim/.gitconfig", comesTo: comesTo() },
  accounts: [],
  chosen: { kind: "this-computers" },
  signInKept: null,
  remoteHost: "github.com",
  keyAddress: null,
  needsKeyAddress: false,
  earlierAddress: null,
  unpushed: 0,
  hasSubmodules: false,
  program: null,
  unusableKey: null,
  leftUserName: null,
  variable: null,
};
