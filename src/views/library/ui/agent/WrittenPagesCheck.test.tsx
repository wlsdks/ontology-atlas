import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { afterEach, expect, it, vi } from "vitest";

import messages from "../../../../../messages/en.json";
import type { PageToLookAt } from "../../model/turns/written-pages";
import { WrittenPagesCheck } from "./WrittenPagesCheck";

const CHANGED = vi.hoisted(() => ({ untracked: false, diff: "-old\n+new", tooLarge: false }));
const at = vi.hoisted(() => ({ page: {} as Partial<PageToLookAt>, list: {}, diff: CHANGED, refusal: null as string | null, reported: vi.fn() }));
vi.mock("@/shared/lib/git/tauri-git", () => ({ gitDocumentDiff: async () => { if (at.refusal) throw at.refusal; return at.diff; } }));
vi.mock("@/shared/lib/failures/report-webview-error", () => ({ reportWebviewError: at.reported }));
afterEach(() => {
  cleanup();
  at.refusal = null;
  at.diff = CHANGED;
  at.page = {};
  at.list = {};
  at.reported.mockClear();
});

const said = messages.library.wiki.writtenPages;
const problem = { code: "uncited-fact", message: "A fact names no source.", line: 12 };
const onOpen = vi.fn();
const show = () => render(
  <IntlProvider locale="en" messages={messages} timeZone="UTC">
    <WrittenPagesCheck
      rootPath="/vault" onOpen={onOpen}
      found={{ pages: [{ path: "wiki/plan.md", slug: "wiki/plan", problems: [problem], isSavedAnswer: false, isGone: false, isUnchecked: false, wayBack: "none", ...at.page }], undoesAll: false, isUndoUnread: false, ...at.list }}
      pages={new Map([["wiki/plan", { title: "Release plan" }]])}
    />
  </IntlProvider>,
);

it("says of a page no undo reaches where it is, that it stays, and that Git has an earlier version", async () => {
  show();
  await screen.findByText(new RegExp(said.inGit));
  expect(screen.getByTestId("library-written-page").textContent).toContain(said.noUndo);
  expect(screen.queryByText(said.undo)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: said.open }));
  expect(onOpen).toHaveBeenCalledWith("wiki/plan");
});

it.each([
  ["it never saw", { untracked: true, diff: "+new", tooLarge: false }],
  ["it is about to see for the first time", { untracked: false, diff: "new file mode 100644\n+new", tooLarge: false }],
  ["it holds as it is now", { untracked: false, diff: "", tooLarge: false }],
])("promises no earlier version of a page %s", async (_, diff) => {
  at.diff = diff;
  show();
  await act(async () => {});
  expect(screen.queryByText(new RegExp(said.inGit))).toBeNull();
});

it.each([
  ["says nothing of Git in a folder that is no repository, which is no fault", "git-repo-missing", 0],
  ["promises no earlier version where Git could not be read, and reports that", "git-command-failed", 1],
])("%s", async (_, code, reports) => {
  at.refusal = code;
  show();
  await act(async () => {});
  expect(screen.queryByText(new RegExp(said.inGit))).toBeNull();
  expect(at.reported).toHaveBeenCalledTimes(reports);
});

it.each([
  ["points to the undo of the request where that takes all of it back", { wayBack: "with-the-request" }, { undoesAll: true }, said.undo],
  ["points to the list where only a press of its own takes the page back", { wayBack: "by-itself" }, {}, said.undoByItself],
  ["says that the list could not be read, and not that nothing goes back", { wayBack: "not-told" }, { isUndoUnread: true }, said.undoUnread],
] as const)("%s", (_, page, list, words) => {
  at.page = page;
  at.list = list;
  show();
  const shown = screen.getByTestId("library-written-pages").textContent;
  expect([said.undo, said.undoByItself, said.undoUnread, said.noUndo].filter((one) => shown?.includes(one))).toEqual([words]);
});

it("offers to open no page that is gone, and says that it was an answer the person saved", () => {
  at.page = { isGone: true, isSavedAnswer: true, problems: [] };
  show();
  expect(screen.getByTestId("library-written-page")).toHaveTextContent(said.answerGone);
  expect(screen.queryByRole("button", { name: said.open })).toBeNull();
});
