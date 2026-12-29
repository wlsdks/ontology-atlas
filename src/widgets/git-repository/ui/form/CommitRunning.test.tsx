import { render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { expect, it } from "vitest";

import messages from "../../../../../messages/en.json";

import type { CommitRun } from "../../model/next-commit";
import { CommitRunning } from "./CommitRunning";

it.each([
  [true, "Waiting to commit"],
  [false, "Running commit hooks"],
])("does not say that hooks run before the commit has its turn: %s", (isWaiting, words) => {
  const run: CommitRun = { step: "commit", of: "commit", runsHooks: true, leftOut: [], sinceMs: Date.now(), shownSinceMs: Date.now(), outcome: null };
  render(
    <IntlProvider locale="en" messages={messages}>
      <CommitRunning run={run} isWaiting={isWaiting} />
    </IntlProvider>,
  );
  expect(screen.getByTestId("git-commit-running").title).toMatch(new RegExp(`^${words}`));
});
