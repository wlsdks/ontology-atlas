import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { afterEach, expect, it, vi } from "vitest";

import messages from "../../../../../messages/en.json";
import { WrittenPagesCheck } from "./WrittenPagesCheck";

const at = vi.hoisted(() => ({ canGoBack: false, diff: { untracked: false, diff: "-old\n+new", tooLarge: false } }));
vi.mock("@/shared/lib/git/tauri-git", () => ({ gitDocumentDiff: async () => at.diff }));
afterEach(cleanup);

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

it("points to the undo of the request where that reaches the page", () => {
  at.canGoBack = true;
  show();
  expect(screen.getByText(said.undo)).toBeDefined();
  expect(screen.getByTestId("library-written-page").textContent).not.toContain(said.noUndo);
});
