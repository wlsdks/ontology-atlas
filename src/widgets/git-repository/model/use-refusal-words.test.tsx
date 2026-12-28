import { renderHook } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { expect, it } from "vitest";

import type { BranchRefusal } from "@/shared/lib/git/repository/branch-acts";

import en from "../../../../messages/en.json";
import ja from "../../../../messages/ja.json";
import ko from "../../../../messages/ko.json";
import zh from "../../../../messages/zh.json";
import { useRefusalWords } from "./use-refusal-words";

const files = ["src/a.ts"];
const NONE = { changed: [], new: [], ignored: [] };
/** Each reason with what its sentence has to name. */
const REASONS: [BranchRefusal, string | null][] = [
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
  ...(["merge", "cherry-pick", "revert", "rebase", "patches", "bisect"] as const).map((operation): [BranchRefusal, null] => [{ kind: "unfinished", operation }, null]),
  [{ kind: "unsettled", files }, "src/a.ts"],
  [{ kind: "filtered", files }, "src/a.ts"],
  ...(["hidden-edit", "only-announced", "in-place-of-committed"] as const).map((because): [BranchRefusal, string] => [{ kind: "not-stashable", files, because }, "src/a.ts"]),
  ...(["converted", "being-written", "marked", "unmovable", "left-beside"] as const).map((kind): [BranchRefusal, string] => [{ kind, files }, "src/a.ts"]),
  [{ kind: "staged-here", files }, "src/a.ts"],
  [{ kind: "not-fetched", files }, "src/a.ts"],
  [{ kind: "branch-gone", branch: "main" }, "main"],
  [{ kind: "commit-gone", commit: "abcdef1234" }, "abcdef1"],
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
