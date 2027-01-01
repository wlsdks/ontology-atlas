import type { Page } from "@playwright/test";

import type { AccountSignIn, GitAccountChosen, GitAccountHere, GitAccountsNow } from "../../../src/shared/contract/git-accounts";
import { comesTo, KIM_ALONE } from "../../helpers/git-accounts";
import { fakeOperations } from "../fake-operations";
import { identityWhere } from "./commit-answers";
import { answerRepository, changesWith, linesLike, rowLike } from "./repository-answers";
import { installGitBridge, openGit } from "./git-bridge";

const HTTPS = "https://github.com/acme/orders-api.git";
const SSH = "git@github.com:acme/orders-api.git";
export const KEY: AccountSignIn = { kind: "key", path: "/Users/kim/keys/work", file: "usable" };
export const SAVED: AccountSignIn = { kind: "saved", user: "kim-client", host: "github.com" };

const sentence = (code: string) => [{ kind: "not-done" as const, failure: { code: code as never, class: "outside" as const, retry: { kind: "ask" as const } } }];

/** Rust's side of the accounts: the list, what the repository has, and a way back of one step. */
export async function answerAccounts(page: Page, { accounts = [], more = {}, chosen = null, isHttps = false, isNameless = false, own = null }: {
  accounts?: { label: string; email: string; signsIn: AccountSignIn }[];
  more?: Partial<GitAccountsNow>;
  /** The label of the account the repository has. */
  chosen?: string | null;
  isHttps?: boolean;
  /** Git knows no name on this computer. */
  isNameless?: boolean;
  /** The repository has a name of its own. */
  own?: { label: string; name: string; email: string } | null;
} = {}) {
  const rust = {
    list: accounts.map((each, at) => ({ id: `id-${at}`, name: "Kim", fromRepository: false, ...each })),
    chosen: (chosen === null ? null : `id-${accounts.findIndex(({ label }) => label === chosen)}`) as string | null,
    earlier: null as string | null,
    own,
    onlyByUndo: null as GitAccountChosen["onlyByUndo"],
    /** What the last choice added to the list. */
    added: null as string | null,
    isHttps,
    matches: true,
    /** The next choice ends so. */
    refuses: null as string | null,
    /** What another program changed before the next way back. */
    left: [] as string[],
    asked: [] as string[],
    more,
  };
  const now = (): GitAccountsNow => ({
    ...KIM_ALONE,
    defaultAccount: isNameless ? null : KIM_ALONE.defaultAccount,
    accounts: rust.list.map(({ id, label, name, email, signsIn, fromRepository }): GitAccountHere => ({
      account: { id, label, name, email, signsIn, fromRepository },
      comesTo: comesTo({
        lines: [
          { key: "user.name", value: name },
          { key: "user.email", value: email },
          ...(signsIn.kind === "key" ? [{ key: "core.sshCommand", value: `ssh -i '${signsIn.path}' -o IdentityFile=none -o IdentitiesOnly=yes -o ControlPath=none` }] : []),
        ],
        address: signsIn.kind === "key" && rust.isHttps ? SSH : null,
      }),
    })),
    chosen: rust.chosen === null ? { kind: rust.own === null ? "this-computers" : "own" } : { kind: "account", id: rust.chosen, matches: rust.matches },
    keyAddress: rust.isHttps ? SSH : null,
    ...rust.more,
  });
  const recorded = identityWhere({ source: "person" });
  const nameless = identityWhere({ name: null, email: null });
  await page.exposeFunction("identityNow", () => {
    if (isNameless && rust.chosen === null) return nameless;
    if (rust.own !== null && rust.chosen === null) return { ...recorded, name: rust.own.name, email: rust.own.email, draw: false };
    const email = rust.list.find(({ id }) => id === rust.chosen)?.email ?? "me@example.com";
    return { ...recorded, name: rust.matches ? "Kim" : "Build Bot", email: rust.matches ? email : "bot@build.example", draw: false };
  });
  await installGitBridge(page, { status: { originAddress: isHttps ? HTTPS : SSH } });
  await page.addInitScript(() => {
    const shell = window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: unknown): Promise<unknown> }; identityNow(): Promise<unknown> };
    const below = shell.__TAURI_INTERNALS__.invoke.bind(shell.__TAURI_INTERNALS__);
    shell.__TAURI_INTERNALS__.invoke = async (command, args) => {
      if (command === "git_identity") return shell.identityNow();
      return command === "git_key_pick" ? "/Users/kim/keys/work" : below(command, args);
    };
  });
  let wanted: string | null = null;
  let typed: { id: string | null; label: string; name: string; email: string; signsIn: AccountSignIn } | null = null;
  await fakeOperations(page, {
    git_accounts_here: now,
    git_accounts_kept: () => ({ defaultAccount: { name: "Kim", email: "me@example.com", file: "/Users/kim/.gitconfig" }, accounts: rust.list }),
    git_account_choose: {
      offer: ({ account }) => {
        wanted = account.kind === "listed" ? account.id : null;
        return { shown: null };
      },
      press: () => {
        rust.asked.push(`choose ${rust.list.find(({ id }) => id === wanted)?.label ?? "default"}`);
        if (rust.refuses !== null) return sentence(rust.refuses);
        rust.earlier = rust.chosen;
        rust.chosen = wanted;
        rust.matches = true;
        const earlier = rust.own;
        rust.own = null;
        if (earlier !== null) rust.list = [...rust.list, { ...earlier, id: `id-${rust.list.length}`, signsIn: { kind: "computer" }, fromRepository: true }];
        rust.added = earlier?.label ?? null;
        return [{ kind: "done", did: { undo: 1, earlierName: earlier?.label ?? null, onlyByUndo: rust.onlyByUndo } }];
      },
    },
    git_account_put_back: {
      offer: () => ({ shown: null }),
      press: () => {
        rust.asked.push("put back");
        rust.chosen = rust.earlier;
        return [{ kind: "done", did: { left: rust.left, staysListed: rust.added } }];
      },
    },
    git_account_save: {
      offer: ({ account }) => {
        typed = { ...account, id: account.id ?? null, signsIn: account.signsIn.kind === "key" ? { ...account.signsIn, file: "usable" } : account.signsIn };
        return { shown: null };
      },
      press: () => {
        const id = typed!.id ?? `id-${rust.list.length}`;
        rust.asked.push(`save ${typed!.label}`);
        rust.list = typed!.id === null ? [...rust.list, { ...typed!, id, fromRepository: false }] : rust.list.map((each) => (each.id === id ? { ...typed!, id, fromRepository: false } : each));
        return [{ kind: "done", did: { id } }];
      },
    },
    git_account_remove: {
      offer: ({ id }) => {
        wanted = id;
        return { shown: null };
      },
      press: () => {
        rust.asked.push("remove");
        rust.list = rust.list.filter(({ id }) => id !== wanted);
        return [{ kind: "done", did: null }];
      },
    },
    git_key_accept: {
      offer: ({ key }) => {
        rust.asked.push(`accept ${key}`);
        return { shown: null };
      },
      press: () => {
        rust.more = { ...rust.more, program: null };
        return [{ kind: "done", did: null }];
      },
    },
  });
  return rust;
}

/** The same on the changed files, with the form of the next commit. */
export async function commitFormWithAccounts(page: Page, answers: Parameters<typeof answerAccounts>[1] = {}, locale?: string) {
  const rust = await answerAccounts(page, answers);
  await answerRepository(page, { changes: [changesWith([rowLike("src/app.ts", "src/a.ts", { added: 1, removed: 1 })], { branch: "main" })], lines: [linesLike("src/app.ts", "src/a.ts")] });
  await openGit(page, locale);
  await page.getByTestId("git-commit-place").waitFor();
  return rust;
}

export async function gitWithAccounts(page: Page, answers: Parameters<typeof answerAccounts>[1] = {}) {
  const rust = await answerAccounts(page, answers);
  await openGit(page);
  return rust;
}

export async function openAccounts(page: Page) {
  await page.getByTestId("git-account-press").click();
  return page.getByTestId("git-account-panel");
}
