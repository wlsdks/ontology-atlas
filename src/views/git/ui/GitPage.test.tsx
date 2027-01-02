import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import koMessages from "../../../../messages/ko.json";
import recordedChanges from "../../../../tests/fixtures/git-screen/git_repository_changes.json";
import stoppedFixture from "../../../../tests/fixtures/git-screen/git_stopped.json";
import type { Doing } from "@/shared/contract/git";
import { clearArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";
import { addressOf, renderScreenInRouter } from "@/tests/helpers/app-router";
import { invokeOf, type OperationFakes } from "@/tests/helpers/fake-operations";
import { treeWith } from "@/tests/helpers/branch-tree";
import { KIM_ALONE } from "@/tests/helpers/git-accounts";
import { branchLike, forkLike, refsWith } from "@/tests/helpers/repository-refs";

import { gitSearch } from "@/shared/lib/navigation/screen-searches";
import { lookAtGitAgain } from "@/shared/lib/open-vault/git-look";
import { pressedSession } from "@/shared/lib/navigation/session-arrival";
import { refreshChangedFileCount } from "@/widgets/git-repository";
import { GitPage } from "./GitPage";

const native = vi.hoisted(() => ({ available: true, invoke: vi.fn(), watchers: [] as Array<(event: { payload: unknown }) => void> }));
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({ ...(await importOriginal<object>()), invoke: native.invoke, isTauri: () => native.available }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (_name: string, handler: (event: { payload: unknown }) => void) => {
    native.watchers.push(handler);
    return () => {};
  }),
}));
const folder = vi.hoisted(() => ({ vaultPath: "/repo/vault" as string | null, reading: "ontology" as "ontology" | "documents" | null, pickAnother: vi.fn() }));
vi.mock("../model/use-open-folder", () => ({ useOpenFolder: () => folder }));
vi.mock("../model/use-ontology-graph", () => ({ useOntologyGraph: () => null }));
vi.mock("@/widgets/atlas-git-panel", async (importOriginal) => ({ ...(await importOriginal<object>()), useConceptCodeStates: () => new Map() }));
const session = vi.hoisted(() => ({ changes: null as unknown }));
vi.mock("@/features/vault-ontology", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useChangesSinceBaseline: () => session.changes,
}));

const TRACKING = {
  initialized: true,
  repoRoot: "/repo",
  branch: "main",
  upstream: "origin/main" as string | null,
  changedCount: 0,
  stagedOutsideVault: [],
  ahead: 0 as number | null,
  behind: 0 as number | null,
  hasOrigin: true,
  detached: false,
  headShortHash: "1a2b3c4",
  headHash: "1a2b3c4d5e6f7890",
};
const NEVER_SENT = { ...TRACKING, branch: "feature-x", upstream: null, ahead: null, behind: null };
const KIM = { draw: true, name: "Kim", email: "kim@work.example", source: "global", sourceName: ".gitconfig" };
const NO_REMOTE = { ...NEVER_SENT, hasOrigin: false };
/** What Rust answers of the names of a repository: `main`, checked out, and one branch more. */
const REFS = refsWith({ branches: [branchLike("main", "f".repeat(40), { isCurrent: true }), branchLike("feat/other", "a".repeat(40)), branchLike("feat/plan", "b".repeat(40))] });
const NOTHING_ASIDE = { back: [], beside: [], kept: [], stashes: [] };
/** Rust's own answer for a repository with nothing uncommitted. */
const CHANGES = recordedChanges.find((each) => each.state === "nothing changed")!.answer!;
const OUTSIDE = { initialized: false, repoRoot: null, branch: null, upstream: null, changedCount: 0, stagedOutsideVault: [], ahead: null, behind: null };

type Answer = unknown | ((args: Record<string, unknown>) => unknown);

/** Git as this page asks it: an answer per command, or a function that may throw Rust's refusal. */
function answerWith(answers: Record<string, Answer> = {}, fakes: OperationFakes = {}) {
  const all: Record<string, Answer> = {
    git_probe: { installed: true, version: "git version 2.49.0" },
    git_status: TRACKING,
    git_incoming: { lastCheck: Date.now() - 12 * 60_000 },
    git_repository_changes: CHANGES,
    git_changed_file_count: 3,
    git_diff: { count: 0, files: [], diff: "", counts: { added: 0, modified: 0, deleted: 0, renamed: 0, total: 0 } },
    git_history: [],
    ...answers,
  };
  native.invoke.mockImplementation(invokeOf({ git_accounts_here: () => KIM_ALONE, git_github_place: () => ({ kind: "unread" }), set_aside_found: () => NOTHING_ASIDE, repository_refs: () => ({ kind: "read", refs: REFS }), commits_past_default: () => ({ kind: "read", past: null }), fork_of_ref: () => ({ kind: "read", fork: null }), branch_tree: () => ({ kind: "read", tree: treeWith({}) }), ...fakes }, async (command, input) => {
    if (!(command in all)) return null;
    const answer = all[command];
    return typeof answer === "function" ? answer(input as Record<string, unknown>) : answer;
  }));
}

const called = (command: string) => native.invoke.mock.calls.filter(([name]) => name === command).map(([, args]) => args);
/** What the page may ask without a press. None of them changes a file, a commit or a setting of the person's. */
const READS = [
  "agent_changes",
  "git_probe",
  "git_status",
  "git_incoming",
  "git_identity",
  // Which account this repository has, from its settings and Atlas's list.
  "git_accounts_here",
  // What is known of GitHub without asking it.
  "git_github_place",
  "git_repository_changes",
  "git_changed_file_count",
  "git_repository_history",
  // Every branch, tag, stash and worktree by name, for the sidebar.
  "repository_refs",
  // How far each branch, and the open one, is from the default branch.
  "commits_past_default",
  "fork_of_ref",
  // The open branches as History draws them.
  "branch_tree",
  // One commit as it was made, for the page beside the list.
  "git_repository_commit",
  "git_agents_here",
  // Whether main is pulled by itself, and that this changed.
  "auto_pull_read",
  "auto_pull_news",
  // Once for a repository: returns files that a stash cut short by a crash had left aside.
  "set_aside_found",
  // Lists the texts that can be put back, and returns a file that an act cut short had left aside.
  "git_held_texts",
  // Whether Atlas may look which agents run here, for `git_agents_here`.
  "work_status_set_agent_sessions_read",
  // Whether anything changed in the worktree, from stats and macOS's notices, and the watcher behind it.
  "work_status_open_worktree",
  "work_status_set_file_pulse",
  "work_status_pause_file_pulse",
];
/** Every other command it called, a new one too. */
const beyondReads = () => native.invoke.mock.calls.map(([name]) => String(name)).filter((name) => !READS.includes(name));

async function openPage(address = "/ko/git/") {
  window.history.replaceState(null, "", address);
  return renderScreenInRouter(
    (search: ReturnType<typeof gitSearch>) => (
      <IntlProvider locale="ko" messages={koMessages} timeZone="UTC">
        <GitPage search={search} />
      </IntlProvider>
    ),
    { validateSearch: gitSearch },
  );
}

/** What the branch's band and the bar beside it say. */
const facts = async () => `${(await screen.findByTestId("git-band")).textContent} ${screen.getByTestId("git-bar").textContent}`;
const press = async (kind: "fetch" | "pull" | "push") => fireEvent.click(await screen.findByTestId(`git-${kind}`));
const told = () => screen.getByTestId("git-bar-told");

beforeEach(() => {
  // The stream of Auto-pull opens a channel, for which the runtime registers a callback.
  vi.stubGlobal("__TAURI_INTERNALS__", { transformCallback: () => 1, unregisterCallback: () => {} });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  native.available = true;
  native.watchers = [];
  folder.vaultPath = "/repo/vault";
  folder.reading = "ontology";
  session.changes = null;
  answerWith();
});
afterEach(() => {
  cleanup();
  native.invoke.mockReset();
  folder.pickAnother.mockReset();
  clearArrivalMemory();
});

describe("the bar over every place", () => {
  it("writes nothing on arrival", async () => {
    await openPage();
    await screen.findByTestId("git-sync");
    await screen.findByTestId("git-repository");
    expect(beyondReads()).toEqual([]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Git");
  });

  it("says the branch, what is not pushed and when it was last fetched", async () => {
    answerWith({ git_status: { ...TRACKING, branch: "fix/walk-seams", ahead: 99 } });
    await openPage();
    expect(await facts()).toContain("Push할 커밋 99개");
    expect(await facts()).toContain("마지막 Fetch 12분 전");
    expect(screen.getByTestId("git-branch")).toHaveTextContent("fix/walk-seams");
  });

  it("says beside the branch only the agents of the open folder's own worktree", async () => {
    const inFix = { state: "working", worktreeId: "fix" };
    const seen = (sessions: unknown[]) => ({ work_status_set_agent_sessions_read: null, git_agents_here: { readSerial: 1, openWorktreeId: "main", sessions } });
    answerWith(seen([inFix, { state: "waiting", worktreeId: "main" }]));
    const first = await openPage();
    const mark = await screen.findByTestId("git-agent-here");
    expect(mark).toHaveAttribute("data-agent-here", "waiting");
    fireEvent.click(mark);
    expect(pressedSession.read(), "Work is told which worktree").toMatchObject({ worktree: "main" });
    pressedSession.write(null);
    first.unmount();

    answerWith(seen([inFix]));
    native.invoke.mockClear();
    await openPage();
    await waitFor(() => expect(called("git_agents_here")).not.toHaveLength(0));
    await act(async () => {});
    expect(screen.queryByTestId("git-agent-here")).toBeNull();
  });

  it.each([
    ["nothing", () => NOTHING_ASIDE],
    ["another press at work", () => ({ refused: { code: "act-busy", class: "not-now", retry: { kind: "never" } } }) as const],
    ["a lock it cannot use", () => ({ refused: { code: "set-aside-lock-unusable", class: "outside", retry: { kind: "never" } } }) as const],
  ])("after a look for a stash that was cut off that comes to %s says nothing, and looks no second time", async (_, answer) => {
    const look = vi.fn(answer);
    answerWith({}, { set_aside_found: look });
    const first = await openPage();
    await waitFor(() => expect(look).toHaveBeenCalledOnce());
    await act(async () => void window.dispatchEvent(new Event("focus")));
    first.unmount();
    await openPage();
    await screen.findByTestId("git-sync");
    expect(look).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("git-found-aside")).toBeNull();
    expect(screen.queryByTestId("git-answer")).toBeNull();
  });

  it("has Stash in the bar beside New branch", async () => {
    answerWith({ git_changed_file_count: 9, git_repository_changes: recordedChanges.find((each) => each.state === "every kind")!.answer! });
    await openPage();
    expect(await screen.findByTestId("git-new-branch")).toBeInTheDocument();
    expect(screen.getByTestId("git-stash-press")).toBeInTheDocument();
  });

  it("lets the time since the last fetch go on while no read answers", async () => {
    const start = Date.parse("2026-12-25T00:00:00Z");
    vi.useFakeTimers({ now: start, toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      answerWith({ git_status: { ...TRACKING, behind: 1 }, git_incoming: { lastCheck: start - 4_000 } });
      await openPage("/ko/git/?tab=ontology");
      expect(await facts()).toContain("마지막 Fetch 방금");
      fireEvent.click(await screen.findByTestId("atlas-git-behind-row"));
      expect(await screen.findByTestId("atlas-git-pull-scope")).toHaveTextContent("마지막 Fetch 방금");
      answerWith({ git_status: () => new Promise(() => undefined), git_incoming: () => new Promise(() => undefined) });
      act(() => vi.advanceTimersByTime(3 * 60_000));
      expect(await facts()).toContain("마지막 Fetch 3분 전");
      expect(screen.getByTestId("atlas-git-pull-scope")).toHaveTextContent("마지막 Fetch 3분 전");
    } finally {
      vi.useRealTimers();
    }
  });

  it("says that Push skips a pre-push hook only where Push can act", async () => {
    const hooks = { git_repository_changes: { ...CHANGES, hooks: { commit: false, prePush: true } } };
    answerWith({ ...hooks, git_status: { ...TRACKING, ahead: 1 } });
    const first = await openPage();
    await waitFor(async () => expect(await facts()).toContain("pre-push 훅 건너뜀"));
    first.unmount();

    answerWith({ ...hooks, git_status: { ...TRACKING, ahead: 1, behind: 1 } });
    await openPage();
    await waitFor(async () => expect(await facts()).toContain("Pull할 커밋 1개"));
    expect(await facts()).not.toContain("pre-push");
  });

  it("keeps a waiting press in the keyboard's reach and answers it once, until the branch moves", async () => {
    let behind = 1;
    answerWith({ git_status: () => ({ ...TRACKING, ahead: 1, behind }) });
    await openPage();
    const push = await screen.findByTestId("git-push");
    expect(push).toHaveAttribute("aria-disabled", "true");
    expect(push).not.toBeDisabled();
    fireEvent.click(push);
    expect(called("git_push_only")).toHaveLength(0);
    expect(told()).toHaveAttribute("role", "status");
    expect(told()).toHaveTextContent(koMessages.atlasGit.bar.wait.pullFirst);
    // One live region holds the answer; the counts beside it are not read again with it.
    expect(screen.getAllByText(koMessages.atlasGit.bar.wait.pullFirst)).toHaveLength(1);
    expect(screen.getByTestId("git-band-facts").closest("[role='status'], [aria-live]")).toBeNull();

    behind = 0;
    await act(async () => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(told()).toBeEmptyDOMElement());
  });

  it("calls git_fetch only when Fetch is pressed, and says so", async () => {
    answerWith({ git_fetch: { ok: true, upstream: "origin/main", ahead: 0, behind: 0, summary: "remote-in-sync" } });
    await openPage();
    await screen.findByTestId("git-fetch");
    expect(called("git_fetch")).toHaveLength(0);
    await press("fetch");
    await waitFor(() => expect(told()).toHaveTextContent(koMessages.atlasGit.remoteDoneFetch));
    expect(called("git_fetch")).toHaveLength(1);
  });

  it.each<[string, () => unknown, string]>([
    ["no origin", () => ({ ok: false, upstream: "", ahead: null, behind: null, summary: "remote-no-upstream" }), koMessages.atlasGit.autoPull.panel.noOrigin.title],
    ["over branches", () => Promise.reject("remote-writes-over-branches: remote.origin.fetch"), `${koMessages.failures["remote-writes-over-branches"]} (remote.origin.fetch)`],
  ])("never says that it fetched where nothing was asked, and says why (%s)", async (_, git_fetch, why) => {
    answerWith({ git_fetch });
    await openPage();
    await press("fetch");
    expect(await screen.findByText(why)).toBeInTheDocument();
    expect(screen.queryByText(koMessages.atlasGit.remoteDoneFetch)).toBeNull();
  });

  it("says at once what a press waits for, and why it gave up, until it is over", async () => {
    let refuse: (reason: string) => void = () => {};
    let behind: Doing | null = "commit";
    answerWith({
      git_fetch: () => new Promise((_, reject) => { refuse = reject; }),
    }, {
      git_wait: () => ({ waiting: [{ doing: "fetch", behind }] }),
    });
    await openPage();
    await screen.findByTestId("git-fetch");
    void press("fetch");
    await waitFor(() => expect(screen.getByTestId("git-answer").textContent).toContain("진행 중인 커밋이 끝나면"));
    behind = null;
    await waitFor(() => expect(screen.getByTestId("git-answer").textContent).toContain("워크트리 정리가 끝나면"));
    await act(async () => refuse("act-busy"));
    await waitFor(() => expect(screen.getByTestId("git-answer").textContent).toBe(koMessages.failures["act-busy"]));
  });

  it("counts what a Pull changed in the reader's language", async () => {
    let behind = 1;
    answerWith({
      git_status: () => ({ ...TRACKING, behind }),
      git_pull: () => {
        behind = 0;
        return { ok: true, upstream: "origin/main", changedFiles: 1 };
      },
    });
    await openPage();
    await press("pull");
    await waitFor(() => expect(told()).toHaveTextContent("저장소에서 파일 1개가 바뀌었어요"));
    expect(called("git_pull")).toHaveLength(1);
  });

  it("says there is nothing to pull only once the remote has answered", async () => {
    answerWith({ git_status: { ...TRACKING, behind: 0 }, git_incoming: { lastCheck: null }, git_pull: { ok: true, upstream: "origin/main", changedFiles: 0 } });
    await openPage();
    expect(await screen.findByTestId("git-pull")).not.toHaveAttribute("aria-disabled");
    await press("pull");
    await waitFor(() => expect(told()).toHaveTextContent("이미 최신이에요"));
    expect(called("git_pull")).toHaveLength(1);
  });

  it("names the files a Pull would replace, five at most, and never reads as pulled", async () => {
    answerWith({ git_status: { ...TRACKING, behind: 1 }, git_pull: { ok: false, inWay: ["a.md", "b/", "메모 1.md", "d", "e", "f", "g"] } });
    await openPage();
    await press("pull");
    const answer = await screen.findByTestId("git-answer");
    expect(answer).toHaveTextContent("Pull하지 않았어요");
    expect(answer).toHaveTextContent("a.md, b/, 메모 1.md, d, e 외 2개");
    expect(told()).toBeEmptyDOMElement();
  });

  describe("after a Pull that could not leave the person's work in place", () => {
    const words = koMessages.atlasGit.pullNotice;
    const OLDER = "57a4".padEnd(40, "0");
    const HASH = "57a5".padEnd(40, "0");
    const KEPT = [{ name: "메모, (1).md", heldBy: "/repo/.git/atlas-second-names-1-0/0" }, { name: "", heldBy: "/repo/.git/atlas-second-names-1-0/1" }];
    const listed = (...hashes: string[]) => ({ repository_refs: () => ({ kind: "read" as const, refs: { ...REFS, stashes: hashes.map((hash) => ({ hash, message: "WIP", isNamed: false, branch: "main", madeAt: "2026-12-28T03:00:00.000Z" })) } }) });
    const pullEnds = (answer: Answer, ...stashes: string[]) => answerWith({ git_status: { ...TRACKING, behind: 1 }, git_pull: answer }, listed(...stashes));
    const throwing = (error: string) => () => {
      throw error;
    };
    const notice = () => screen.findByTestId("git-pull-notice");
    const lines = (card: HTMLElement) => within(card).getAllByRole("listitem").map((line) => line.textContent);

    const reason = (card: HTMLElement) => card.querySelector('[data-part="reason"]')?.textContent;

    it("says in one notice that it failed, why, and that the edits are in Stashes, and opens the newest", async () => {
      pullEnds({ ok: false, failed: "local-changes", stashes: [HASH], earlierStashes: [OLDER] }, HASH, OLDER);
      await openPage();
      await press("pull");
      const card = await notice();
      expect(within(card).getByRole("heading")).toHaveTextContent(words.failed);
      expect(reason(card)).toBe(koMessages.failures["local-changes"]);
      expect(lines(card)).toEqual([words.inStash, words.earlierToo]);
      expect(screen.queryByTestId("git-answer")).toBeNull();
      await waitFor(() => expect(told()).toBeEmptyDOMElement());
      fireEvent.click(within(card).getByRole("button", { name: koMessages.atlasGit.act.found.show }));
      await waitFor(() => expect(window.location.search).toContain(HASH));
    });

    it("claims no overlap where only an earlier Pull left edits", async () => {
      pullEnds({ ok: true, upstream: "origin/main", changedFiles: 1, earlierStashes: [HASH], earlierCommits: [OLDER] }, HASH);
      await openPage();
      await press("pull");
      const card = await notice();
      expect(within(card).getByRole("heading")).toHaveTextContent(words.aside);
      expect(lines(card)).toEqual([words.earlierAlone, words.earlierInCommit.replace("{commit}", OLDER.slice(0, 10))]);
    });

    it("names the one commit that holds the edits and copies its whole hash", async () => {
      const writeText = vi.fn(async () => {});
      vi.stubGlobal("navigator", Object.assign(Object.create(navigator) as Navigator, { clipboard: { writeText } }));
      try {
        pullEnds({ ok: false, failed: "local-changes", commits: [HASH] });
        await openPage();
        await press("pull");
        const card = await notice();
        expect(within(card).getByRole("heading")).toHaveTextContent(words.failed);
        expect(lines(card)).toEqual([words.inCommit.replace("{commit}", HASH.slice(0, 10))]);
        fireEvent.click(within(card).getByRole("button", { name: words.copy }));
        await waitFor(() => expect(writeText).toHaveBeenCalledWith(HASH));
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("says it went well and that the edits overlap where a stash of this Pull holds them", async () => {
      pullEnds({ ok: true, upstream: "origin/main", changedFiles: 1, stashes: [HASH] }, HASH);
      await openPage();
      await press("pull");
      const card = await notice();
      expect(within(card).getByRole("heading")).toHaveTextContent(words.pulled);
      expect(lines(card)).toEqual([words.inStashOverlapped]);
      await waitFor(() => expect(told()).toHaveTextContent("저장소에서 파일 1개가 바뀌었어요"));
    });

    it("says why it failed first, then each kept text with its place, and nothing on the line", async () => {
      pullEnds({ ok: false, failed: "local-changes", kept: KEPT });
      await openPage();
      await press("pull");
      const card = await notice();
      expect(within(card).getByRole("heading")).toHaveTextContent(words.failed);
      expect(reason(card)).toBe(koMessages.failures["local-changes"]);
      expect(card).toHaveTextContent(words.kept);
      expect(screen.queryByTestId("git-answer")).toBeNull();
      expect(lines(card)).toEqual([KEPT[0]!.name + KEPT[0]!.heldBy, koMessages.atlasGit.act.keptNameless + KEPT[1]!.heldBy]);
    });

    it("says of a note that nobody can read that it is one, and not that a text is there", async () => {
      pullEnds({ ok: true, upstream: "origin/main", changedFiles: 1, kept: [{ name: "", heldBy: "/repo/.git/atlas/note", isNote: true }] });
      await openPage();
      await press("pull");
      const card = await notice();
      expect(within(card).getByRole("heading")).toHaveTextContent(koMessages.atlasGit.act.noteUnread);
      expect(lines(card)).toEqual(["/repo/.git/atlas/note"]);
      expect(card).not.toHaveTextContent(words.kept);
    });

    it("stands after the person left and came back, and goes when they close it", async () => {
      pullEnds({ ok: false, failed: "local-changes", kept: KEPT });
      const first = await openPage();
      await press("pull");
      await notice();
      first.unmount();
      await openPage();
      fireEvent.click(within(await notice()).getByRole("button", { name: koMessages.atlasGit.act.close }));
      expect(screen.queryByTestId("git-pull-notice")).toBeNull();
    });

    it("drops a text the next Pull no longer names, and keeps the commit nobody names again", async () => {
      const answers = [{ ok: false, failed: "local-changes", commits: [HASH], kept: KEPT }, { ok: true, upstream: "origin/main", changedFiles: 2 }];
      pullEnds(() => answers.shift());
      await openPage();
      await press("pull");
      expect(lines(await notice())).toHaveLength(3);
      await waitFor(() => expect(screen.getByTestId("git-pull")).not.toHaveAttribute("aria-disabled", "true"));
      await press("pull");
      await waitFor(() => expect(screen.queryByTestId("git-pull-kept")).toBeNull());
      const card = await notice();
      expect(within(card).getByRole("heading")).toHaveTextContent(words.aside);
      expect(lines(card)).toHaveLength(1);
    });

    it("keeps a text through a Pull that failed without an answer", async () => {
      const answers: (() => unknown)[] = [() => ({ ok: true, upstream: "origin/main", changedFiles: 2, kept: KEPT }), throwing("network-unreachable")];
      pullEnds(() => answers.shift()!());
      await openPage();
      await press("pull");
      await notice();
      await waitFor(() => expect(screen.getByTestId("git-pull")).not.toHaveAttribute("aria-disabled", "true"));
      await press("pull");
      await screen.findByTestId("git-answer");
      expect(lines(await notice())).toHaveLength(2);
    });

    it("goes once its stash is gone from the list", async () => {
      let stashes = [HASH];
      answerWith({ git_status: { ...TRACKING, behind: 1 }, git_pull: { ok: false, failed: "local-changes", stashes: [HASH] } }, { repository_refs: () => listed(...stashes).repository_refs() });
      await openPage();
      await press("pull");
      await notice();
      await waitFor(() => expect(screen.getByTestId("git-pull")).not.toHaveAttribute("aria-disabled", "true"));
      stashes = [];
      await act(async () => void window.dispatchEvent(new Event("focus")));
      await waitFor(() => expect(screen.queryByTestId("git-pull-notice")).toBeNull());
    });
  });

  it("names the person's own changed files a Pull was refused over, and leaves Git's words out", async () => {
    answerWith({ git_status: { ...TRACKING, behind: 1 }, git_pull: { ok: false, changed: ["src/app.ts", "메모.md"] } });
    await openPage();
    await press("pull");
    const answer = await screen.findByTestId("git-answer");
    expect(answer).toHaveTextContent("Pull하지 않았어요. Pull을 막고 있는 내 변경부터 커밋하세요: src/app.ts, 메모.md");
    expect(told()).toBeEmptyDOMElement();
  });

  it("binds a push to the commit on show and holds the bar while it runs", async () => {
    let finish: (answer: unknown) => void = () => {};
    answerWith({ git_status: { ...TRACKING, ahead: 2 }, git_push_only: () => new Promise((resolve) => (finish = resolve)) });
    await openPage();
    await press("push");
    expect(called("git_push_only")[0]).toMatchObject({ expectedBranch: "main", expectedHead: TRACKING.headHash, expectedUpstream: "origin/main", setUpstream: false });
    for (const kind of ["fetch", "pull", "push"]) expect(screen.getByTestId(`git-${kind}`)).toHaveAttribute("aria-disabled", "true");
    await press("push");
    expect(called("git_push_only")).toHaveLength(1);
    await act(async () => finish({ pushed: true, upstreamSet: true, message: null, guidance: null }));
    await waitFor(() => expect(told()).toHaveTextContent(koMessages.atlasGit.remoteDonePush));
  });

  it("says git's reason when a push reached no remote, and keeps the commits to push", async () => {
    answerWith({
      git_status: { ...TRACKING, ahead: 2 },
      git_push_only: { pushed: false, upstreamSet: false, message: "remote-unreachable: fatal: could not read from remote repository.", guidance: null },
    });
    await openPage();
    await press("push");
    expect(await screen.findByTestId("git-answer")).toHaveTextContent("원격 저장소에 닿지 못했어요");
    expect(screen.getByTestId("git-answer")).toHaveTextContent("could not read from remote repository");
    expect(await facts()).toContain("Push할 커밋 2개");
    expect(told()).toBeEmptyDOMElement();
  });

  it("a merge the Pull left open is said, and holds Pull and Push with its own words", async () => {
    let attempted = false;
    answerWith({
      git_status: () => ({ ...TRACKING, behind: 1, operation: attempted ? "merge" : null }),
      git_pull: () => {
        attempted = true;
        throw "pull-conflict: CONFLICT (content): Merge conflict in docs/elements/bar.md";
      },
    });
    await openPage();
    await press("pull");
    expect(await screen.findByTestId("git-answer")).toHaveTextContent("충돌");
    expect(await facts()).toContain(koMessages.atlasGit.merge.title);
    await press("pull");
    expect(called("git_pull")).toHaveLength(1);
    expect(told()).toHaveTextContent(koMessages.atlasGit.bar.wait.merging);
  });

  it("names every other act git stopped in", async () => {
    answerWith({ git_status: { ...TRACKING, operation: "patches" } });
    await openPage();
    expect(await facts()).toContain("끝나지 않은 패치 적용");
  });
});

describe("a branch and its remote", () => {
  it("sends a branch the remote has never seen, and follows it", async () => {
    answerWith({ git_status: NEVER_SENT, git_push_only: { pushed: true, upstreamSet: true, message: null, guidance: null } });
    await openPage();
    expect(await facts()).toContain("아직 원격 브랜치가 없어요");
    expect(screen.queryByTestId("git-connect")).toBeNull();
    await press("push");
    expect(called("git_push_only")[0]).toMatchObject({ expectedBranch: "feature-x", expectedUpstream: null, setUpstream: true });
    expect(await screen.findByTestId("git-answer")).toHaveTextContent("feature-x 브랜치를 origin에 Push했어요");
    expect(called("git_set_remote")).toHaveLength(0);
  });

  it("says a first send succeeded even when following it failed", async () => {
    answerWith({ git_status: NEVER_SENT, git_push_only: { pushed: true, upstreamSet: false, message: "push-tracking-not-set", guidance: null } });
    await openPage();
    await press("push");
    expect(await screen.findByTestId("git-answer")).toHaveTextContent("Push했지만");
  });

  it("refuses a push from a branch that changed meanwhile, and shows the new one", async () => {
    let changed = false;
    answerWith({
      git_status: () => (changed ? { ...NEVER_SENT, branch: "other" } : NEVER_SENT),
      git_push_only: () => {
        changed = true;
        throw "push-state-changed";
      },
    });
    await openPage();
    await press("push");
    expect(await screen.findByTestId("git-answer")).toHaveTextContent("Push하지 않았어요");
    expect(screen.getByTestId("git-branch")).toHaveTextContent("other");
  });

  it("offers Pull after a refused push, until the branch or its commits move", async () => {
    let status: Record<string, unknown> = { ...TRACKING, ahead: 1 };
    answerWith({
      git_status: () => status,
      git_push_only: { pushed: false, upstreamSet: false, message: "push-non-fast-forward", guidance: "git pull" },
    });
    await openPage();
    await press("push");
    expect(await screen.findByTestId("git-answer")).toHaveTextContent("먼저 Pull한 뒤 다시 Push해 주세요");
    expect(screen.getByTestId("git-push")).toHaveAttribute("aria-disabled", "true");

    const shows = async (next: Record<string, unknown>, asksForPull: boolean) => {
      status = { ...status, ...next };
      await act(async () => void window.dispatchEvent(new Event("focus")));
      await waitFor(() => expect(screen.getByTestId("git-push").getAttribute("aria-disabled")).toBe(asksForPull ? "true" : null));
    };
    await shows({ branch: "other" }, false);
    await shows({ branch: "main" }, true);
    await shows({ headHash: "the merge on top" }, false);
  });

  it.each(["fetch", "pull"] as const)("lets the branch be pushed again after a %s that brought nothing", async (kind) => {
    answerWith({
      git_status: { ...TRACKING, ahead: 1 },
      git_push_only: { pushed: false, upstreamSet: false, message: "push-non-fast-forward", guidance: "git pull" },
      git_fetch: { ok: true, upstream: "origin/main", ahead: 1, behind: 0, summary: null },
      git_pull: { ok: true, upstream: "origin/main", changedFiles: 0 },
    });
    await openPage();
    await press("push");
    await waitFor(() => expect(screen.getByTestId("git-push")).toHaveAttribute("aria-disabled", "true"));
    await press(kind);
    await waitFor(() => expect(screen.getByTestId("git-push")).not.toHaveAttribute("aria-disabled"));
  });

  it("reads again when history moves elsewhere, with the window never left", async () => {
    let ahead = 0;
    answerWith({ git_status: () => ({ ...TRACKING, ahead }) });
    await openPage();
    await press("push");
    expect(told()).toHaveTextContent(koMessages.atlasGit.bar.wait.nothingToPush);
    const reads = called("git_status").length;
    ahead = 1;
    await act(async () => void lookAtGitAgain());
    await waitFor(() => expect(called("git_status").length).toBeGreaterThan(reads));
  });

  it("asks for no pull once a terminal sent the refused commit", async () => {
    let ahead = 1;
    answerWith({
      git_status: () => ({ ...TRACKING, ahead }),
      git_push_only: { pushed: false, upstreamSet: false, message: "push-non-fast-forward", guidance: "git pull" },
    });
    await openPage();
    await press("push");
    await press("push");
    await waitFor(() => expect(told()).toHaveTextContent(koMessages.atlasGit.bar.wait.pullFirst));
    ahead = 0;
    await act(async () => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(screen.queryByTestId("git-answer")).toBeNull());
    await press("push");
    expect(told()).toHaveTextContent(koMessages.atlasGit.bar.wait.nothingToPush);
  });

  it("keeps the outcome of a push in sight when the read after it fails", async () => {
    let sent = false;
    answerWith({
      git_status: () => {
        if (sent) throw "git-command-failed";
        return NEVER_SENT;
      },
      git_push_only: () => {
        sent = true;
        return { pushed: true, upstreamSet: false, message: "push-tracking-not-set", guidance: null };
      },
    });
    await openPage();
    await press("push");
    expect(await screen.findByTestId("atlas-git-retry")).toBeInTheDocument();
    expect(await screen.findByTestId("git-answer")).toHaveTextContent("Push했지만");
  });

  it("on no branch names the commit and waits with a way out", async () => {
    answerWith({ git_status: { ...NEVER_SENT, branch: "HEAD", detached: true, headShortHash: "f3e793f" } });
    await openPage();
    const branch = await screen.findByTestId("git-branch");
    expect(branch).toHaveTextContent("f3e793f");
    expect(branch).not.toHaveTextContent("HEAD");
    await press("push");
    expect(told()).toHaveTextContent(koMessages.atlasGit.bar.wait.detached);
    expect(called("git_push_only")).toHaveLength(0);
  });

  it("claims nothing when Git does not say whether a remote exists", async () => {
    answerWith({ git_status: { ...NEVER_SENT, hasOrigin: undefined } });
    await openPage();
    expect(await facts()).toContain(koMessages.atlasGit.upstreamUnknown);
    expect(screen.queryByTestId("git-connect")).toBeNull();
    expect(screen.getByTestId("git-push")).toHaveAttribute("aria-disabled", "true");
  });

  it("calls an email unfamiliar only where there are commits to know it from", async () => {
    const git_identity = KIM;
    const says = koMessages.atlasGit.account.unfamiliar;
    for (const [headHash, warns] of [["f".repeat(40), true], [null, false]] as const) {
      answerWith({ git_identity, git_status: { ...NO_REMOTE, headHash } });
      const page = await openPage();
      fireEvent.click(await screen.findByTestId("git-account-press"));
      expect(screen.getByTestId("git-account-panel").textContent!.includes(says), String(headHash)).toBe(warns);
      page.unmount();
    }
  });

  it("connects a remote with the address as typed, and sends nothing", async () => {
    let saved = false;
    answerWith({
      git_status: () => (saved ? NEVER_SENT : NO_REMOTE),
      git_set_remote: () => {
        saved = true;
        return { ok: true, remote: "origin", url: "git@github.com:me/repo.git", replaced: null };
      },
    });
    await openPage();
    expect(screen.queryByTestId("git-sync")).toBeNull();
    expect(screen.queryByTestId("git-connect-address")).toBeNull();
    fireEvent.click(await screen.findByTestId("git-connect"));
    const address = await screen.findByTestId("git-connect-address");
    expect(address).toHaveFocus();
    expect(screen.getByTestId("git-connect-submit")).toBeDisabled();
    fireEvent.change(address, { target: { value: "git@github.com:me/repo.git" } });
    fireEvent.click(screen.getByTestId("git-connect-submit"));
    expect(await screen.findByTestId("git-answer")).toHaveTextContent("원격 저장소를 연결했어요. 아직 보낸 것은 없어요. Push를 누르면 커밋을 보내요.");
    expect(called("git_set_remote")).toEqual([{ vaultPath: "/repo/vault", url: "git@github.com:me/repo.git" }]);
    expect(called("git_push_only")).toHaveLength(0);
    // The branch's first push waits in the same place.
    expect(screen.queryByTestId("git-connect-address")).toBeNull();
    expect(screen.getByTestId("git-push")).not.toHaveAttribute("aria-disabled");
  });

  it.each(["remote-unreachable", "remote-auth"])("leads from a push that ends with %s to the address, and changes it as it is typed", async (code) => {
    let address = "https://host.example/shp.git";
    answerWith({
      git_status: () => ({ ...NEVER_SENT, originAddress: address }),
      git_push_only: { pushed: false, upstreamSet: false, message: `${code}: fatal: no`, guidance: null },
      git_set_remote: () => {
        address = "https://host.example/shop.git";
        return { ok: true, remote: "origin", url: address, replaced: "https://host.example/shp.git" };
      },
    });
    await openPage();
    await press("push");
    fireEvent.click(await screen.findByTestId("git-answer-address"));
    const field = await screen.findByTestId("git-connect-address");
    expect(field).toHaveValue("https://host.example/shp.git");
    expect(screen.getByTestId("git-connect-submit"), "the same address is no change").toBeDisabled();
    fireEvent.change(field, { target: { value: "https://host.example/shop.git" } });
    fireEvent.click(screen.getByTestId("git-connect-submit"));
    expect(await screen.findByText(/원격 저장소 주소를 바꿨어요/)).toBeInTheDocument();
    expect(called("git_set_remote")).toEqual([{ vaultPath: "/repo/vault", url: "https://host.example/shop.git" }]);
    expect(called("git_push_only")).toHaveLength(1);
    expect(screen.queryByTestId("git-connect-address")).toBeNull();
  });

  it("leads to no address where the remote that failed is another one than origin", async () => {
    answerWith({
      git_identity: KIM,
      git_status: { ...TRACKING, upstream: "upstream/main", originAddress: "https://host.example/my-fork.git" },
      git_fetch: () => {
        throw "remote-unreachable: fatal: no";
      },
    });
    await openPage();
    await press("fetch");
    await waitFor(() => expect(document.body).toHaveTextContent(koMessages.failures["remote-unreachable"]));
    expect(screen.queryByTestId("git-answer-address")).toBeNull();
    fireEvent.click(await screen.findByTestId("git-account-press"));
    fireEvent.click(await screen.findByTestId("git-account-remote-change"));
    expect(await screen.findByTestId("git-connect-remote")).toHaveTextContent(koMessages.atlasGit.remoteChangeAside);
  });

  it.each([undefined, "host.example:shop.git"])("asks for the whole address where %s is all that may be told", async (originAddress) => {
    answerWith({ git_identity: KIM, git_status: { ...NEVER_SENT, originAddress, originHidesSignIn: true } });
    await openPage();
    fireEvent.click(await screen.findByTestId("git-account-press"));
    expect(screen.getByTestId("git-account-panel")).toHaveTextContent(originAddress ?? koMessages.atlasGit.account.remoteUnread);
    fireEvent.click(screen.getByTestId("git-account-remote-change"));
    expect(await screen.findByTestId("git-connect-address")).toHaveValue("");
    expect(screen.getByTestId("git-connect-remote")).toHaveTextContent(koMessages.atlasGit.remoteChangeUnread);
  });

  it("closes the address form on Escape, and says under it why git refused", async () => {
    answerWith({
      git_status: NO_REMOTE,
      git_set_remote: () => {
        throw "git-command-failed: fatal: no";
      },
    });
    await openPage();
    fireEvent.click(await screen.findByTestId("git-connect"));
    fireEvent.change(await screen.findByTestId("git-connect-address"), { target: { value: "x" } });
    fireEvent.click(screen.getByTestId("git-connect-submit"));
    expect(await screen.findByTestId("git-connect-error")).toHaveTextContent(koMessages.atlasGit.remoteFailedSafe);
    fireEvent.keyDown(screen.getByTestId("git-connect-address"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("git-connect-address")).toBeNull());
    expect(screen.getByTestId("git-connect")).toHaveFocus();
  });
});

it("closes the sidebar that lies over the list on Escape, and leaves the key to nothing behind it", async () => {
  const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  const behind = vi.fn();
  window.addEventListener("keydown", behind);
  try {
    answerWith({});
    await openPage();
    fireEvent.click(await screen.findByTestId("git-side-open"));
    fireEvent.keyDown(within(screen.getByTestId("git-side")).getAllByRole("button")[0]!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("git-side")).toBeNull());
    expect(behind).not.toHaveBeenCalled();
  } finally {
    width.mockRestore();
    window.removeEventListener("keydown", behind);
  }
});

describe("the bar and the files", () => {
  const MERGING = recordedChanges.find((each) => each.state === "merge")!.answer!;
  const EVERY = recordedChanges.find((each) => each.state === "every kind")!.answer! as unknown as { rows: Array<{ path: string; noTick: string | null; leftOut: string | null }> };
  const comeBack = () => act(async () => void window.dispatchEvent(new Event("focus")));
  /** Stands for the rows: jsdom has no height, so none of them is drawn. */
  const listHeight = () => screen.getByTestId("git-files").style.height;
  const barSays = () => screen.getByTestId("git-band-facts").textContent!.includes(koMessages.atlasGit.merge.title);

  const says = () => `bar ${barSays() ? "merges" : "done"}, list ${screen.queryByTestId("git-stopped") ? "merges" : "done"}`;

  /** Git in the middle of a merge, until `ends` as in a terminal. From then on an answer waits for its `release`. */
  function mergeOutside() {
    let isOver = false;
    const waiting: Record<string, Array<() => void>> = { git_status: [], git_repository_changes: [] };
    const answers = (command: string, during: unknown, after: unknown) => () =>
      isOver ? new Promise((resolve) => waiting[command]!.push(() => resolve(after))) : during;
    answerWith({
      git_status: answers("git_status", { ...TRACKING, operation: "merge" }, { ...TRACKING, headHash: "b" }),
      git_repository_changes: answers("git_repository_changes", MERGING, { ...CHANGES, head: "b" }),
      git_stopped: stoppedFixture.find((each) => (each.answer as { operation?: string } | null)?.operation === "merge")!.answer,
    });
    return {
      ends: () => void (isOver = true),
      release: (command: string) => act(async () => waiting[command]!.splice(0).forEach((answer) => answer())),
    };
  }

  it.each([
    ["git_status", "git_repository_changes"],
    ["git_repository_changes", "git_status"],
  ])("leave a merge that ended in a terminal at once, when the window comes back and %s is read first", async (first, second) => {
    const { ends, release } = mergeOutside();
    await openPage();
    await screen.findByTestId("git-stopped");
    ends();
    await comeBack();
    await release(first);
    expect(says()).toBe("bar merges, list merges");
    await release(second);
    expect(says()).toBe("bar done, list done");
  });

  it("leave it at once when the page is opened again", async () => {
    const { ends, release } = mergeOutside();
    const first = await openPage();
    await screen.findByTestId("git-stopped");
    first.unmount();
    ends();
    await openPage();
    await screen.findByTestId("git-stopped");
    await release("git_status");
    expect(says()).toBe("bar merges, list merges");
    await release("git_repository_changes");
    expect(says()).toBe("bar done, list done");
  });

  it("stay as they are under a pointer on the list, and move together when it leaves", async () => {
    let head = "a";
    const rows = EVERY.rows;
    answerWith({
      git_status: () => ({ ...TRACKING, headHash: head, ahead: head === "a" ? 1 : 2 }),
      git_repository_changes: () => ({ ...EVERY, lock: null, head, rows: head === "a" ? rows : rows.slice(3) }),
    });
    await openPage();
    const list = (await screen.findByTestId("git-files")).parentElement!;
    list.dispatchEvent(new Event("pointerenter"));
    const shown = [await facts(), listHeight()];
    head = "b";
    const reads = called("git_repository_changes").length;
    await comeBack();
    expect(called("git_repository_changes").length).toBeGreaterThan(reads);
    expect([await facts(), listHeight()]).toEqual(shown);
    await act(async () => void list.dispatchEvent(new Event("pointerleave")));
    await waitFor(() => expect(listHeight()).not.toBe(shown[1]));
    expect(await facts()).not.toBe(shown[0]);
  });

  it("tell of a commit made in a terminal to whoever comes back by the keyboard, wherever the pointer rests", async () => {
    let head = "a";
    answerWith({
      git_status: () => ({ ...TRACKING, headHash: head, ahead: head === "a" ? 0 : 1 }),
      git_repository_changes: () => ({ ...EVERY, lock: null, head, rows: head === "a" ? EVERY.rows : EVERY.rows.slice(3) }),
      git_push_only: { pushed: true, upstreamSet: true, message: null, guidance: null },
    });
    await openPage();
    (await screen.findByTestId("git-files")).parentElement!.dispatchEvent(new Event("pointerenter"));
    const height = listHeight();
    await act(async () => void window.dispatchEvent(new Event("blur")));
    head = "b";
    await comeBack();
    await waitFor(() => expect(listHeight()).not.toBe(height));
    await press("push");
    await waitFor(() => expect(called("git_push_only")).toHaveLength(1));
  });

  it("are shown while the folder changes faster than it is read, and read one at a time", async () => {
    let ahead = 1;
    let isSlow = false;
    const waiting: Array<() => void> = [];
    answerWith({
      git_status: () => ({ ...TRACKING, ahead }),
      git_repository_changes: () => (isSlow ? new Promise((resolve) => waiting.push(() => resolve(CHANGES))) : CHANGES),
    });
    await openPage();
    await waitFor(() => expect(screen.getByTestId("git-bar")).toHaveTextContent("1개"));
    await waitFor(() => expect(called("git_repository_changes").length).toBeGreaterThan(0));
    isSlow = true;
    for (ahead = 2; ahead < 5; ahead += 1) await comeBack();
    expect(waiting).toHaveLength(1);
    await act(async () => waiting.shift()!());
    expect(screen.getByTestId("git-bar")).toHaveTextContent("2개");
    // One more for all that happened meanwhile.
    expect(waiting).toHaveLength(1);
    await act(async () => waiting.shift()!());
    expect(screen.getByTestId("git-bar")).toHaveTextContent("5개");
    expect(waiting).toHaveLength(0);
  });

  it.each(["a press", "a return to the page"])("keep a chosen file that is away while another Git writes, after %s", async (way) => {
    const rows = EVERY.rows.filter((row) => row.noTick === null && row.leftOut === null).slice(0, 3);
    let answer: object = { ...EVERY, lock: null, rows, total: 3 };
    answerWith({ git_repository_changes: () => answer, git_fetch: { ok: true, upstream: "origin/main", ahead: 0, behind: 0, summary: null } });
    const first = await openPage();
    const all = async () => (await screen.findByTestId("git-tick-all")) as HTMLInputElement;
    // Pressed twice if all are ticked already: every choice is by hand from here on.
    if ((await all()).checked) fireEvent.click(await all());
    fireEvent.click(await all());
    expect((await all()).checked).toBe(true);
    const height = listHeight();

    answer = { ...answer, rows: rows.slice(2), total: 1, lock: { file: ".git/index.lock", forSeconds: 0 } };
    if (way === "a press") await press("fetch");
    else {
      first.unmount();
      await openPage();
    }
    await waitFor(() => expect(listHeight()).not.toBe(height));
    answer = { ...answer, rows, total: 3, lock: null };
    await comeBack();
    await waitFor(() => expect(listHeight()).toBe(height));
    expect((await all()).checked).toBe(true);
  });

  it("show nothing of a folder whose answer waited for the pointer once another one is open", async () => {
    let head = "a";
    answerWith({
      git_status: (args: { vaultPath: string }) => (args.vaultPath === "/repo/vault" ? { ...TRACKING, headHash: head } : { ...TRACKING, repoRoot: "/two", branch: "second", headHash: "f" }),
      git_repository_changes: (args: { vaultPath: string }) =>
        args.vaultPath === "/repo/vault" ? { ...EVERY, lock: null, head, rows: head === "a" ? EVERY.rows : EVERY.rows.slice(3) } : { ...CHANGES, branch: "second", head: "f" },
    });
    folder.vaultPath = "/two/vault";
    const page = await openPage();
    await waitFor(() => expect(screen.getByTestId("git-branch")).toHaveTextContent("second"));
    folder.vaultPath = "/repo/vault";
    await page.rerender();
    (await screen.findByTestId("git-files")).parentElement!.dispatchEvent(new Event("pointerenter"));
    head = "b";
    await comeBack();
    const branches: string[] = [];
    const watch = new MutationObserver(() => branches.push(screen.getByTestId("git-branch").textContent!));
    folder.vaultPath = "/two/vault";
    watch.observe(document.body, { childList: true, characterData: true, subtree: true });
    await page.rerender();
    await waitFor(() => expect(screen.getByTestId("git-branch")).toHaveTextContent("second"));
    watch.disconnect();
    expect(new Set(branches)).toEqual(new Set([screen.getByTestId("git-branch").textContent]));
  });

  it("show nothing of the folder a push ran in once another one is open", async () => {
    let answerPush: (answer: unknown) => void = () => {};
    answerWith({
      git_status: (args: { vaultPath: string }) => (args.vaultPath === "/repo/vault" ? { ...TRACKING, ahead: 2 } : { ...TRACKING, repoRoot: "/two", branch: "second", headHash: "f" }),
      git_push_only: () => new Promise((resolve) => (answerPush = resolve)),
    });
    const page = await openPage();
    await press("push");
    folder.vaultPath = "/two/vault";
    await page.rerender();
    await waitFor(() => expect(screen.getByTestId("git-branch")).toHaveTextContent("second"));
    const before = called("git_status").length;
    await act(async () => answerPush({ pushed: true, upstreamSet: true, message: null, guidance: null }));
    // The bar is free for the next press once the act is over.
    await waitFor(() => expect(screen.getByTestId("git-fetch")).not.toHaveAttribute("aria-disabled"));
    expect(screen.getByTestId("git-branch")).toHaveTextContent("second");
    expect(called("git_status")).toHaveLength(before);

    folder.vaultPath = "/repo/vault";
    await page.rerender();
    await waitFor(() => expect(told()).toHaveTextContent(koMessages.atlasGit.remoteDonePush));
  });

  it.each([
    ["fetch", "git_fetch", { ok: true, upstream: "origin/main", ahead: 0, behind: 0, summary: null }, koMessages.atlasGit.remoteBusy, koMessages.atlasGit.remoteDoneFetch],
    ["pull", "git_pull", { ok: true, upstream: "origin/main", changedFiles: 1 }, koMessages.atlasGit.track.pulling, "저장소에서 파일 1개가 바뀌었어요"],
    ["push", "git_push_only", { pushed: true, upstreamSet: true, message: null, guidance: null }, koMessages.atlasGit.track.pushing, koMessages.atlasGit.remoteDonePush],
  ] as const)("belong to the folder: a %s runs on while the person is on another screen, and is told once they are back", async (kind, command, answer, during, after) => {
    let head = "a";
    let end: () => void = () => {};
    const git = {
      git_status: () => ({ ...TRACKING, headHash: head, ahead: kind === "push" && head === "a" ? 1 : 0, behind: kind === "pull" && head === "a" ? 1 : 0 }),
      [command]: () =>
        new Promise((resolve) => {
          end = () => {
            head = "b";
            resolve(answer);
          };
        }),
    };
    answerWith(git);
    // It ends while they are back, then while they are away.
    for (const endsAway of [false, true]) {
      head = "a";
      const before = called(command).length;
      const first = await openPage();
      await waitFor(() => expect(screen.getByTestId(`git-${kind}`)).not.toHaveAttribute("aria-disabled"));
      await press(kind);
      await waitFor(() => expect(told()).toHaveTextContent(during));
      first.unmount();
      if (endsAway) await act(async () => end());
      const again = await openPage();
      if (!endsAway) {
        await waitFor(() => expect(told()).toHaveTextContent(during));
        await press(kind);
        expect(called(command)).toHaveLength(before + 1);
        await act(async () => end());
      }
      await waitFor(() => expect(told()).toHaveTextContent(after));
      expect(screen.getByTestId("git-fetch")).not.toHaveAttribute("aria-disabled");
      again.unmount();
    }
  });
});

describe("the places of the sidebar", () => {
  const place = (key: string) => document.querySelector<HTMLElement>(`[data-side="${key}"] [data-row-index]`)!;
  const EVERY_KIND = { git_changed_file_count: 9, git_repository_changes: recordedChanges.find((each) => each.state === "every kind")!.answer! };
  const NOTHING = { git_changed_file_count: 0 };
  /** The rail counts the files of the open folder; this page only reads that number. */
  const arrive = async (address?: string) => {
    const page = await openPage(address);
    await act(() => refreshChangedFileCount(folder.vaultPath!));
    return page;
  };
  let nth = 0;
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
    // A folder of its own: the count of its files is kept for as long as the app runs.
    folder.vaultPath = `/repo-${(nth += 1)}/map`;
  });

  it("opens on History with nothing uncommitted, names another place in the address and returns to it", async () => {
    answerWith(NOTHING);
    const first = await arrive();
    await waitFor(() => expect(addressOf(first.router)).toBe("/ko/git/?tab=history"));
    fireEvent.click(place("ontology"));
    expect(await screen.findByTestId("atlas-git-panel")).toBeInTheDocument();
    expect(screen.queryByTestId("git-repository")).toBeNull();
    await waitFor(() => expect(addressOf(first.router)).toBe("/ko/git/?tab=ontology"));
    first.unmount();

    // The rail links to the plain address: the place left open is the one that opens.
    const again = await arrive();
    expect(await screen.findByTestId("atlas-git-panel")).toBeInTheDocument();
    await waitFor(() => expect(addressOf(again.router)).toBe("/ko/git/?tab=ontology"));
    fireEvent.click(place("changes"));
    await waitFor(() => expect(addressOf(again.router)).toBe("/ko/git/?tab=changes"));
    expect(screen.getByTestId("git-repository")).toBeInTheDocument();
    // Back is the place before, not the page before.
    await act(async () => again.router.history.back());
    await waitFor(() => expect(addressOf(again.router)).toBe("/ko/git/?tab=ontology"));
  });

  it("opens on Changes with something uncommitted, and chooses again on the next arrival", async () => {
    answerWith(EVERY_KIND);
    const first = await arrive();
    await waitFor(() => expect(addressOf(first.router)).toBe("/ko/git/?tab=changes"));
    // The last file was committed on the page: it stays, for its answer stands there.
    answerWith(NOTHING);
    await act(() => refreshChangedFileCount(folder.vaultPath!));
    expect(addressOf(first.router)).toBe("/ko/git/?tab=changes");
    first.unmount();
    const again = await arrive();
    await waitFor(() => expect(addressOf(again.router)).toBe("/ko/git/?tab=history"));
  });

  it("asks for the plain history of the checked-out commit before the files are read, and once", async () => {
    let answer = (_: unknown) => {};
    answerWith({ ...NOTHING, git_repository_changes: () => new Promise((resolve) => (answer = resolve)) }, { branch_tree: () => ({ kind: "unread", why: "unreadable" }) });
    await arrive("/ko/git/?tab=history");
    await waitFor(() => expect(called("git_repository_history")).toHaveLength(1));
    expect(called("fork_of_ref")).toEqual([expect.objectContaining({ hash: "f".repeat(40) })]);
    await act(async () => answer({ ...CHANGES, head: "f".repeat(40) }));
    expect(called("git_repository_history")).toHaveLength(1);
  });

  it("reads another branch from a press on it, and asks Git to change nothing", async () => {
    answerWith(NOTHING, { fork_of_ref: () => ({ kind: "read", fork: forkLike({ commits: 19, changedFiles: 4 }) }) });
    const { router } = await arrive();
    await waitFor(() => expect(document.querySelector('[data-side="branch:feat/other"]')).not.toBeNull());
    fireEvent.click(place("branch:feat/other"));
    await waitFor(() => expect(addressOf(router)).toBe("/ko/git/?at=branch%3Afeat%2Fother"));
    expect(await screen.findByTestId("git-place-head")).toHaveTextContent("feat/other");
    await waitFor(() => expect(screen.getByTestId("git-place-facts")).toHaveTextContent("main에 없는 커밋 19개"));
    await waitFor(() => expect(called("git_repository_history")).toContainEqual(expect.objectContaining({ from: "a".repeat(40) })));
    expect(beyondReads()).toEqual([]);
  });

  it("tells that the repository does not hold the commit an address names, and drops the name", async () => {
    answerWith({ ...NOTHING, git_repository_commit: null });
    const { router } = await arrive(`/ko/git/?tab=history&commit=${"9".repeat(40)}`);
    expect(await screen.findByTestId("git-answer")).toHaveTextContent("이 저장소에 없는 커밋이에요: 99999999");
    expect(addressOf(router)).toBe("/ko/git/?tab=history");
  });

  it("closes the open commit on Escape after a return, when nothing has the keyboard", async () => {
    answerWith({ ...NOTHING, git_repository_commit: () => new Promise(() => {}) });
    const { router } = await arrive(`/ko/git/?tab=history&commit=${"9".repeat(40)}`);
    await screen.findByTestId("git-repository");
    expect(document.body).toHaveFocus();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => expect(addressOf(router)).toBe("/ko/git/?tab=history"));
  });

  it("falls back where the address names a branch that is gone", async () => {
    answerWith(EVERY_KIND);
    const { router } = await arrive("/ko/git/?at=branch%3Agone");
    await waitFor(() => expect(addressOf(router)).toBe("/ko/git/?tab=changes"));
  });

  it("opens the document an address names over the place left open, though the list kept from before lacks it, and drops the name", async () => {
    const clean = await arrive("/ko/git/?tab=changes");
    await screen.findByTestId("git-repository");
    await waitFor(() => expect(called("git_repository_changes")).not.toHaveLength(0));
    fireEvent.click(place("ontology"));
    await waitFor(() => expect(addressOf(clean.router)).toBe("/ko/git/?tab=ontology"));
    clean.unmount();

    answerWith(EVERY_KIND);
    const { router } = await arrive("/ko/git/?document=orders");
    const files = await screen.findByTestId("git-files");
    expect(await within(files).findByRole("button", { current: true })).toHaveTextContent("map/orders.md");
    await waitFor(() => expect(addressOf(router)).toBe("/ko/git/?tab=changes"));
  });

  it("calls the ontology Documents for a folder without a map, and leaves it out for an empty one", async () => {
    folder.reading = "documents";
    const documents = await arrive();
    await screen.findByTestId("git-side");
    expect(place("ontology")).toHaveTextContent("문서");
    documents.unmount();

    folder.reading = null;
    await openPage("/ko/git/?tab=ontology");
    expect(await screen.findByTestId("git-repository")).toBeInTheDocument();
    expect(document.querySelector('[data-side="ontology"]')).toBeNull();
  });
});

describe("before a folder can be recorded", () => {
  it("shows the install guide when Git is not on the computer", async () => {
    answerWith({ git_probe: { installed: false, version: null } });
    await openPage();
    expect(await screen.findByTestId("atlas-git-not-installed")).toBeInTheDocument();
    expect(screen.queryByTestId("git-bar")).toBeNull();
  });

  it("sends a folderless app user to the folder picker and asks Git nothing", async () => {
    folder.vaultPath = null;
    await openPage();
    expect(await screen.findByTestId("atlas-git-pick-vault")).toBeInTheDocument();
    const steps = [...screen.getByTestId("atlas-git-ladder").querySelectorAll("li")];
    // The remote is optional, so the ladder has no step for it.
    expect(steps.map((step) => step.getAttribute("data-step-state"))).toEqual(["done", "current", "todo"]);
    // The news of Auto-pull is listened to whatever is open; it asks Git nothing.
    expect([...new Set(native.invoke.mock.calls.map(([name]) => name))]).toEqual(["auto_pull_news"]);
    expect(native.watchers).toHaveLength(0);
  });

  it("makes the repository only from its press, and commits nothing with it", async () => {
    let made = false;
    answerWith({
      git_status: () => (made ? TRACKING : OUTSIDE),
      git_init: () => {
        made = true;
        return { initialized: true, reason: null, repoRoot: "/repo/vault", branch: "main", changedCount: 3 };
      },
    });
    await openPage();
    const start = await screen.findByTestId("atlas-git-init");
    const setup = screen.getByTestId("atlas-git-setup");
    // What is made and how to undo it, before the press.
    expect(setup).toHaveTextContent("이 폴더는 아직 Git 저장소가 아니에요");
    expect(setup).toHaveTextContent("커밋할 때마다 무엇을 언제 누가 바꿨는지 기록으로 남아요.");
    expect(setup).toHaveTextContent("이 폴더 안에 .git 폴더 하나가 생겨요. 파일은 그대로 있고, 커밋은 Push하기 전까지 이 컴퓨터에만 있어요.");
    expect(setup).toHaveTextContent("나중에 되돌리려면 .git 폴더를 지우세요. 파일은 남지만 그 안의 커밋은 사라져요.");
    const steps = [...screen.getByTestId("atlas-git-ladder").querySelectorAll("li")];
    expect(steps.map((step) => step.getAttribute("data-step-state"))).toEqual(["done", "done", "current"]);
    expect(called("git_init")).toHaveLength(0);
    fireEvent.click(start);
    expect(await screen.findByTestId("git-bar")).toBeInTheDocument();
    expect(beyondReads()).toEqual(["git_init"]);
  });

  it("offers another folder, and no new repository, where the open one is Git's own", async () => {
    answerWith({ git_status: { ...OUTSIDE, holdsGitData: true } });
    await openPage();
    const pick = await screen.findByRole("button", { name: "폴더 고르기" });
    const setup = screen.getByTestId("atlas-git-setup");
    expect(setup).toHaveTextContent("작업 파일이 아니라 Git 데이터가 담긴 폴더예요");
    expect(setup).toHaveTextContent("작업하는 폴더를 대신 여세요. 이 저장소를 클론한 폴더도 돼요.");
    // Neither the press nor the command to copy: both would make an empty repository in this one.
    expect(screen.queryByTestId("atlas-git-init")).toBeNull();
    expect(screen.queryByTestId("atlas-git-init-copy")).toBeNull();
    expect(folder.pickAnother).not.toHaveBeenCalled();
    fireEvent.click(pick);
    expect(folder.pickAnother).toHaveBeenCalledOnce();
    expect(called("git_init")).toHaveLength(0);
  });

  it("lists this session's changes, and nothing where it knows of none", async () => {
    answerWith({ git_status: OUTSIDE });
    const unknown = await openPage();
    await screen.findByTestId("atlas-git-init");
    expect(screen.queryByTestId("atlas-git-session-changes")).toBeNull();
    unknown.unmount();

    const changes = { total: 4, addedConcepts: 1, changedConcepts: 2, removedConcepts: 0, addedRelations: 1, removedRelations: 0, touched: ["a", "b", "c"] };
    session.changes = changes;
    const some = await openPage();
    expect(await screen.findByTestId("atlas-git-session-changes")).toHaveTextContent("개념 추가 1");
    expect(screen.getByTestId("atlas-git-session-changes")).toHaveTextContent("개념 수정 2");
    some.unmount();

    session.changes = { ...changes, total: 0, addedConcepts: 0, changedConcepts: 0, addedRelations: 0, touched: [] };
    await openPage();
    await screen.findByTestId("atlas-git-init");
    expect(screen.queryByTestId("atlas-git-session-changes")).toBeNull();
  });

  it("a read that failed offers another try in the same place", async () => {
    let broken = true;
    answerWith({
      git_status: () => {
        if (broken) throw "git-command-failed: fatal: bad object HEAD";
        return TRACKING;
      },
    });
    await openPage();
    const error = await screen.findByTestId("atlas-git-load-error");
    broken = false;
    fireEvent.click(within(error).getByTestId("atlas-git-retry"));
    expect(await screen.findByTestId("git-bar")).toBeInTheDocument();
  });
});
