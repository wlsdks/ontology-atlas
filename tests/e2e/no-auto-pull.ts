import type { Page } from "@playwright/test";

import type { AutoPullNow } from "../../src/shared/contract/git-auto-pull";
import { KIM_ALONE } from "../helpers/git-accounts";
import { fakeOperations } from "./fake-operations";

/** As every repository starts: nobody switched it on. */
export const AUTO_PULL_OFF: AutoPullNow = { isOn: false, branch: "main", place: { kind: "here" }, state: { kind: "off" }, askedAt: null, waitsSinceAt: null, moves: [] };

/** The rail asks on every screen whether Auto-pull needs the person, who waits and what went on without Atlas, and Git what agents changed, so each stand-in for the app answers it. */
export const answerWithoutAutoPull = (page: Page) =>
  fakeOperations(page, { agent_changes: () => ({ requests: [], takenBack: [] }), auto_pull_read: () => AUTO_PULL_OFF, task_while_closed: () => ({ whileClosed: null }), git_accounts_here: () => KIM_ALONE, auto_pull_news: { open: (_, tell) => tell.snapshot({ changes: 0, needsPerson: [] }) }, waiting_agents: { open: (_, tell) => tell.snapshot({ repositories: [] }) } });
