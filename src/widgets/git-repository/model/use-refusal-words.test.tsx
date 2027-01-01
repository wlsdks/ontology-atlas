import { renderHook } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { expect, it } from "vitest";

import type { Acts, SharedCode } from "@/shared/lib/atlas-client/call";
import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";

import en from "../../../../messages/en.json";
import ja from "../../../../messages/ja.json";
import ko from "../../../../messages/ko.json";
import zh from "../../../../messages/zh.json";
import { useFailureWords, useRefusalWords, type SaidRefusal } from "./use-refusal-words";

const files = ["src/a.ts"];
const NONE = { changed: [], new: [], ignored: [] };
/** Each reason with what its sentence has to name. */
const REASONS: [SaidRefusal, string | null][] = [
  [{ kind: "moved", now: { branch: "main", head: null } }, "main"],
  [{ kind: "moved", now: { branch: null, head: null } }, null],
  [{ kind: "already-here", branch: "main" }, "main"],
  [{ kind: "open-elsewhere", branch: "main", folder: "/work/held" }, "held"],
  [{ kind: "in-way", ...NONE, changed: files }, "src/a.ts"],
  [{ kind: "in-way", ...NONE, ignored: files }, "src/a.ts"],
  [{ kind: "clash", files }, "src/a.ts"],
  [{ kind: "name-taken", branch: "main" }, "main"],
  [{ kind: "name-not-allowed", name: "a..b" }, "a..b"],
  [{ kind: "name-not-allowed", name: "a b" }, null],
  ...(["merge", "cherry-pick", "revert", "rebase", "patches", "bisect"] as const).map((operation): [SaidRefusal, null] => [{ kind: "unfinished", operation }, null]),
  [{ kind: "unsettled", files }, "src/a.ts"],
  [{ kind: "filtered", files }, "src/a.ts"],
  ...(["hidden-edit", "only-announced", "in-place-of-committed"] as const).map((because): [SaidRefusal, string] => [{ kind: "not-stashable", files, because }, "src/a.ts"]),
  ...(["converted", "being-written", "marked", "unmovable"] as const).map((kind): [SaidRefusal, string] => [{ kind, files }, "src/a.ts"]),
  [{ kind: "staged-here", files }, "src/a.ts"],
  [{ kind: "not-fetched", files }, "src/a.ts"],
  [{ kind: "branch-gone", branch: "main" }, "main"],
  [{ kind: "commit-gone", commit: "abcdef1234" }, "abcdef1"],
  [{ kind: "noted-over", file: ".git/ORIG_HEAD", branch: "feat/mine" }, "feat/mine"],
  [{ kind: "stash-gone", stash: "abcdef1234" }, "abcdef1"],
  [{ kind: "no-commit" }, null],
  [{ kind: "nothing-to-stash" }, null],
  [{ kind: "locked", file: ".git/index.lock" }, ".git/index.lock"],
];

it.each(Object.entries({ en, ko, ja, zh }))("each reason is said in its own words and names what it is about (%s)", (locale, messages) => {
  const { result } = renderHook(() => useRefusalWords(), { wrapper: ({ children }) => <IntlProvider locale={locale} messages={messages}>{children}</IntlProvider> });
  const said = REASONS.map(([why]) => result.current(why));
  expect(new Set(said).size).toBe(REASONS.length);
  for (const [at, [, named]] of REASONS.entries()) if (named !== null) expect(said[at]).toContain(named);
  // A folder of the asked name, or the asked name a folder of it: the branch in the way is named, and why.
  for (const [asked, branch] of [["feat/x", "feat/x/y"], ["feat/x/y", "Feat/x"]] as const) {
    const words = result.current({ kind: "name-taken", branch }, asked);
    expect(words).toContain(branch);
    expect(words).not.toBe(result.current({ kind: "name-taken", branch }, branch));
  }
  expect(result.current({ kind: "clash", files: Array.from({ length: 7 }, (_, i) => `f${i}`) })).toMatch(/f4.*2/);
});

type ActOnBranches = "branch_create" | "branch_switch" | "stash_drop" | "stash_make" | "stash_restore" | "stash_return";
/** Every code of the contract; one Rust adds does not compile until it stands here, and then has to have words. */
const CODES: Record<Acts[ActOnBranches]["code"] | SharedCode, true> = {
  "act-busy": true, "act-cut-off": true, "act-on-record": true, "another-atlas": true, "app-closing": true, "atlas-defect": true, "bridge-broken": true, "cannot-lock-record": true,
  "cannot-record": true, "deadline-passed": true, "git-command-failed": true, "git-conditional-settings": true, "git-filters-unread": true, "git-not-runnable": true, "git-read-timeout": true,
  "git-repo-missing": true, "git-repository-filter": true, "invalid-input": true, "offer-expired": true, "set-aside-lock-unusable": true, starting: true, "target-changed": true,
  "unknown-operation": true, "vault-missing": true, "vault-root-not-granted": true, "vault-unreadable": true,
};

it.each(Object.entries({ en, ko, ja, zh }))("no failure of these acts is told by its bare code (%s)", (locale, messages) => {
  const { result } = renderHook(() => useFailureWords(useFailureLookup()), { wrapper: ({ children }) => <IntlProvider locale={locale} messages={messages}>{children}</IntlProvider> });
  for (const code of Object.keys(CODES)) expect(result.current(code), code).not.toBe(code);
  expect(result.current("act-busy")).toBe(messages.atlasGit.refused.busy);
  expect(result.current("set-aside-lock-unusable")).toContain("atlas-set-aside.lock");
});
