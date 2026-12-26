import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { afterEach, expect, it, vi } from "vitest";

import messages from "../../../../../messages/en.json";
import { WrittenPagesCheck } from "./WrittenPagesCheck";

const at = vi.hoisted(() => ({ canGoBack: false, diff: { untracked: false, diff: "-old\n+new", tooLarge: false }, refusal: null as string | null, reported: vi.fn() }));
vi.mock("@/shared/lib/git/tauri-git", () => ({ gitDocumentDiff: async () => { if (at.refusal) throw at.refusal; return at.diff; } }));
vi.mock("@/shared/lib/failures/report-webview-error", () => ({ reportWebviewError: at.reported }));
afterEach(() => {
  cleanup();
  at.refusal = null;
  at.reported.mockClear();
});

const said = messages.library.wiki.writtenPages;
const problem = { code: "uncited-fact", message: "A fact names no source.", line: 12 };
const onOpen = vi.fn();
const show = () => render(
  <IntlProvider locale="en" messages={messages} timeZone="UTC">
    <WrittenPagesCheck
      rootPath="/vault" onOpen={onOpen}
      found={[{ path: "wiki/plan.md", slug: "wiki/plan", problems: [problem], isSavedAnswer: false, isUnchecked: false, canGoBack: at.canGoBack }]}
      pages={new Map([["wiki/plan", { title: "Release plan" }]])}
    />
  </IntlProvider>,
);

it("says of a page no undo reaches where it is, that it stays, and that Git has an earlier version", async () => {
  at.canGoBack = false;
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
  at.canGoBack = false;
  at.diff = diff;
  show();
  await act(async () => {});
  expect(screen.queryByText(new RegExp(said.inGit))).toBeNull();
});

it.each([
  ["says nothing of Git in a folder that is no repository, which is no fault", "git-repo-missing", 0],
  ["promises no earlier version where Git could not be read, and reports that", "git-command-failed", 1],
])("%s", async (_, code, reports) => {
  at.canGoBack = false;
  at.refusal = code;
  show();
  await act(async () => {});
  expect(screen.queryByText(new RegExp(said.inGit))).toBeNull();
  expect(at.reported).toHaveBeenCalledTimes(reports);
});

it("points to the undo of the request where that reaches the page", () => {
  at.canGoBack = true;
  show();
  expect(screen.getByText(said.undo)).toBeDefined();
  expect(screen.getByTestId("library-written-page").textContent).not.toContain(said.noUndo);
});
