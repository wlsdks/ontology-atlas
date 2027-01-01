// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p git-review --lib git_accounts::operations::generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** Which Git account this repository has, and what choosing each other one would write. */
    git_accounts_here: { kind: 'fetch'; input: GitAccountsHereInput; output: GitAccountsNow; code: 'git-account-address' | 'git-account-address-needed' | 'git-account-address-rule' | 'git-account-earlier-name' | 'git-account-gone' | 'git-account-invisible' | 'git-account-label' | 'git-account-own-user' | 'git-account-saved-sign-in' | 'git-account-settings-outside' | 'git-account-settings-overruled' | 'git-account-settings-variable' | 'git-account-undo-gone' | 'git-accounts-damaged' | 'git-accounts-newer' | 'git-accounts-not-kept' | 'git-accounts-too-many' | 'git-command-failed' | 'git-identity-invalid' | 'git-key-gone' | 'git-key-not-alone' | 'git-key-open' | 'git-key-path' | 'git-repo-missing' | 'git-settings-busy' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** The Git accounts registered on this computer, and the name and email Git has for it. */
    git_accounts_kept: { kind: 'fetch'; input: GitAccountsKeptInput; output: GitAccountList; code: 'git-account-address' | 'git-account-address-needed' | 'git-account-address-rule' | 'git-account-earlier-name' | 'git-account-gone' | 'git-account-invisible' | 'git-account-label' | 'git-account-own-user' | 'git-account-saved-sign-in' | 'git-account-settings-outside' | 'git-account-settings-overruled' | 'git-account-settings-variable' | 'git-account-undo-gone' | 'git-accounts-damaged' | 'git-accounts-newer' | 'git-accounts-not-kept' | 'git-accounts-too-many' | 'git-command-failed' | 'git-identity-invalid' | 'git-key-gone' | 'git-key-not-alone' | 'git-key-open' | 'git-key-path' | 'git-repo-missing' | 'git-settings-busy' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
  }
  interface Acts {
    /** Has this repository commit under one Git account and try its sign-in first, or this computer's. */
    git_account_choose: { kind: 'act'; input: GitAccountChooseInput; shown: null; did: GitAccountChosen; code: 'git-account-address' | 'git-account-address-needed' | 'git-account-address-rule' | 'git-account-earlier-name' | 'git-account-gone' | 'git-account-invisible' | 'git-account-label' | 'git-account-own-user' | 'git-account-saved-sign-in' | 'git-account-settings-outside' | 'git-account-settings-overruled' | 'git-account-settings-variable' | 'git-account-undo-gone' | 'git-accounts-damaged' | 'git-accounts-newer' | 'git-accounts-not-kept' | 'git-accounts-too-many' | 'git-command-failed' | 'git-identity-invalid' | 'git-key-gone' | 'git-key-not-alone' | 'git-key-open' | 'git-key-path' | 'git-repo-missing' | 'git-settings-busy' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Puts back the account, the sign-in and the address this repository had before a choice. */
    git_account_put_back: { kind: 'act'; input: GitAccountPutBackInput; shown: null; did: GitAccountPutBackDone; code: 'git-account-address' | 'git-account-address-needed' | 'git-account-address-rule' | 'git-account-earlier-name' | 'git-account-gone' | 'git-account-invisible' | 'git-account-label' | 'git-account-own-user' | 'git-account-saved-sign-in' | 'git-account-settings-outside' | 'git-account-settings-overruled' | 'git-account-settings-variable' | 'git-account-undo-gone' | 'git-accounts-damaged' | 'git-accounts-newer' | 'git-accounts-not-kept' | 'git-accounts-too-many' | 'git-command-failed' | 'git-identity-invalid' | 'git-key-gone' | 'git-key-not-alone' | 'git-key-open' | 'git-key-path' | 'git-repo-missing' | 'git-settings-busy' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Takes a Git account off this computer's list, and leaves every repository as it is. */
    git_account_remove: { kind: 'act'; input: GitAccountRemoveInput; shown: null; did: null; code: 'git-account-address' | 'git-account-address-needed' | 'git-account-address-rule' | 'git-account-earlier-name' | 'git-account-gone' | 'git-account-invisible' | 'git-account-label' | 'git-account-own-user' | 'git-account-saved-sign-in' | 'git-account-settings-outside' | 'git-account-settings-overruled' | 'git-account-settings-variable' | 'git-account-undo-gone' | 'git-accounts-damaged' | 'git-accounts-newer' | 'git-accounts-not-kept' | 'git-accounts-too-many' | 'git-command-failed' | 'git-identity-invalid' | 'git-key-gone' | 'git-key-not-alone' | 'git-key-open' | 'git-key-path' | 'git-repo-missing' | 'git-settings-busy' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Adds a Git account to this computer's list, or changes one of it, and leaves every repository as it is. */
    git_account_save: { kind: 'act'; input: GitAccountSaveInput; shown: null; did: GitAccountSaved; code: 'git-account-address' | 'git-account-address-needed' | 'git-account-address-rule' | 'git-account-earlier-name' | 'git-account-gone' | 'git-account-invisible' | 'git-account-label' | 'git-account-own-user' | 'git-account-saved-sign-in' | 'git-account-settings-outside' | 'git-account-settings-overruled' | 'git-account-settings-variable' | 'git-account-undo-gone' | 'git-accounts-damaged' | 'git-accounts-newer' | 'git-accounts-not-kept' | 'git-accounts-too-many' | 'git-command-failed' | 'git-identity-invalid' | 'git-key-gone' | 'git-key-not-alone' | 'git-key-open' | 'git-key-path' | 'git-repo-missing' | 'git-settings-busy' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Lets Push, Pull and Fetch offer the key this repository names, while it names that key alone. */
    git_key_accept: { kind: 'act'; input: GitKeyAcceptInput; shown: null; did: null; code: 'git-account-address' | 'git-account-address-needed' | 'git-account-address-rule' | 'git-account-earlier-name' | 'git-account-gone' | 'git-account-invisible' | 'git-account-label' | 'git-account-own-user' | 'git-account-saved-sign-in' | 'git-account-settings-outside' | 'git-account-settings-overruled' | 'git-account-settings-variable' | 'git-account-undo-gone' | 'git-accounts-damaged' | 'git-accounts-newer' | 'git-accounts-not-kept' | 'git-accounts-too-many' | 'git-command-failed' | 'git-identity-invalid' | 'git-key-gone' | 'git-key-not-alone' | 'git-key-open' | 'git-key-path' | 'git-repo-missing' | 'git-settings-busy' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
  }
}

/**
 * How an account signs in, for a row of it.
 */
export type AccountSignIn = { "kind": "computer" } | { "kind": "key", path: string, file: KeyFileHere, } | { "kind": "saved", user: string, host: string, };

export type AccountWanted = { "kind": "this-computers", } | { "kind": "listed", id: string, };

/**
 * The vault a caller names. It is opened only once it is granted, which is asked when a read runs and
 * never while the input decodes: decoding runs on the main thread, where a folder on a drive that
 * does not answer would freeze the window.
 */
export type AskedVault = string;

export type ChosenAccount = { "kind": "nobody" } | { "kind": "this-computers" } | { "kind": "account", id: GitAccountId,
/**
 * `false` where a terminal or an agent changed the name, the email or the sign-in since.
 */
matches: boolean, } | { "kind": "own" };

/**
 * What a press writes here.
 */
export type ComesTo = { lines: Array<SettingLine>,
/**
 * The address `origin` gets, where it changes.
 */
address: string | null,
/**
 * A key, and a host whose SSH address Atlas does not know: the press needs it typed.
 */
needsAddress: boolean,
/**
 * The saved sign-in is for another host than the remote's, or the remote is not reached by HTTPS.
 */
isSignInUnused: boolean, };

/**
 * How many.
 */
export type Count = number;

/**
 * What Git has for this computer. It is found there and kept nowhere.
 */
export type DefaultAccount = { name: string, email: string, file: string, };

export type DefaultAccountHere = { name: string, email: string, file: string, comesTo: ComesTo, };

export type GitAccountChooseInput = { vaultPath: AskedVault, account: AccountWanted,
/**
 * The SSH address of `origin`, where a key needs it and Atlas does not know the host.
 */
address?: string | null, };

export type GitAccountChosen = {
/**
 * What `git_account_put_back` takes, until Atlas closes.
 */
undo: number,
/**
 * The account of the list that has the name and email the repository had of its own.
 */
earlierName: string | null,
/**
 * What the repository had of its own and only `undo` brings back.
 */
onlyByUndo: LostPart | null, };

export type GitAccountHere = { account: GitAccountRow, comesTo: ComesTo, };

/**
 * An account of the list, as the page names it.
 */
export type GitAccountId = string;

export type GitAccountList = {
/**
 * `null` where Git has no name or no email on this computer.
 */
defaultAccount: DefaultAccount | null, accounts: Array<GitAccountRow>, };

export type GitAccountPutBackDone = {
/**
 * The settings that another program changed since, which stay as it left them.
 */
left: Array<string>,
/**
 * The account that the choice put on the list for the name that stands here again.
 */
staysListed: string | null, };

export type GitAccountPutBackInput = { vaultPath: AskedVault, undo: number, };

export type GitAccountRemoveInput = { id: string, };

export type GitAccountRow = { id: GitAccountId, label: string, name: string, email: string, signsIn: AccountSignIn,
/**
 * It was found in a repository, and nobody has edited it since.
 */
fromRepository: boolean, };

export type GitAccountSaveInput = { account: GitAccountTyped, };

export type GitAccountSaved = { id: GitAccountId, };

/**
 * An account as the page typed it.
 */
export type GitAccountTyped = {
/**
 * The account that is changed; a new one where there is none.
 */
id?: string | null, label: string, name: string, email: string, signsIn: SignInTyped, };

export type GitAccountsHereInput = { vaultPath: AskedVault, };

export type GitAccountsKeptInput = Record<symbol, never>;

/**
 * The accounts, for the one repository that is open.
 */
export type GitAccountsNow = {
/**
 * `null` where Git has no name or no email on this computer.
 */
defaultAccount: DefaultAccountHere | null, accounts: Array<GitAccountHere>, chosen: ChosenAccount,
/**
 * Why the sign-in stays as it is whichever account is chosen.
 */
signInKept: SignInKept | null, remoteHost: string | null,
/**
 * The address `origin` gets with any key, where it changes.
 */
keyAddress: string | null,
/**
 * A key needs the SSH address of `origin` typed: Atlas does not know how this host writes one.
 */
needsKeyAddress: boolean,
/**
 * The address `origin` had before a key was chosen; every other way of signing in gives it back.
 */
earlierAddress: string | null,
/**
 * Commits that no remote has; each keeps its email.
 */
unpushed: Count, hasSubmodules: boolean, program: NamedProgram | null,
/**
 * The key this repository names, where `ssh` would not take it.
 */
unusableKey: UnusableKey | null,
/**
 * A user that the repository names for its sign-in, beside which no account of the list is told.
 */
leftUserName: LeftUserName | null,
/**
 * The variable Atlas was started with that says how `ssh` signs in, where it wins here.
 */
variable: string | null, };

export type GitKeyAcceptInput = { vaultPath: AskedVault,
/**
 * The key the person saw.
 */
key: string, };

/**
 * Whether `ssh` would take a key.
 */
export type KeyFileHere = "usable" | "gone" | "open-to-others";

/**
 * A user that stands in the repository's settings and that Atlas did not write.
 */
export type LeftUserName = {
/**
 * `null` where it is for every host, or the setting does not say for which.
 */
host: string | null, };

export type LostPart = "name" | "sign-in" | "name-and-sign-in";

/**
 * The repository names a program to sign in with that was not chosen here, and Atlas starts none.
 */
export type NamedProgram = {
/**
 * The key, where the program is `ssh` in the one form Atlas writes and nothing else is named.
 */
key: string | null, };

/**
 * One line of the repository's own settings; without a value it is taken out.
 */
export type SettingLine = { key: string, value: string | null, };

/**
 * Why a choice leaves the address and the sign-in as they are.
 */
export type SignInKept = "in-address" | "other-push-address";

export type SignInTyped = { "kind": "computer", } | { "kind": "key", path: string, } | { "kind": "saved", user: string, host: string, };

export type UnusableKey = { path: string, file: KeyFileHere, };
