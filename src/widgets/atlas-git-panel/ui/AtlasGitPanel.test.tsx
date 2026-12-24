import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { IntlProvider } from "use-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import koMessages from "../../../../messages/ko.json";
import type { GraphChanges } from "@/shared/lib/open-vault/graph-protocol";
import { AtlasGitPanel } from "./AtlasGitPanel";

// No router mounts here; the link is an anchor whose href names the address it opens.
vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));

const tauriApiMock = vi.hoisted(() => ({
  runtimeAvailable: false,
  invoke: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: tauriApiMock.invoke,
  isTauri: () => tauriApiMock.runtimeAvailable,
}));

/**
 * The desktop file watcher's event channel. `listen` hands back the handlers so a test can
 * play the role of the Rust watcher and say "the folder changed".
 */
const tauriEventMock = vi.hoisted(() => ({
  handlers: [] as Array<(event: { payload: unknown }) => void>,
  listen: vi.fn(async (_name: string, handler: (event: { payload: unknown }) => void) => {
    tauriEventMock.handlers.push(handler);
    return () => {
      tauriEventMock.handlers = tauriEventMock.handlers.filter((h) => h !== handler);
    };
  }),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: tauriEventMock.listen,
}));

afterEach(() => {
  tauriApiMock.runtimeAvailable = false;
  tauriApiMock.invoke.mockReset();
  tauriEventMock.handlers = [];
  tauriEventMock.listen.mockClear();
});

function renderPanel(ui: React.ReactElement) {
  return render(
    <IntlProvider locale="ko" messages={koMessages} timeZone="UTC">
      {ui}
    </IntlProvider>,
  );
}

const STATUS_WITH_CHANGES = {
  initialized: true,
  repoRoot: "/repo",
  branch: "main",
  upstream: "origin/main",
  changedCount: 2,
  stagedOutsideVault: [],
  ahead: 2,
  behind: 1,
  headHash: "1a2b3c4d5e6f7890",
};

const DIFF_WITH_CHANGES = {
  count: 2,
  files: [
    {
      path: "docs/capabilities/foo.md",
      status: "added",
      kind: "capability",
      slug: "capabilities/foo",
      renamedFrom: null,
      readAt: 1_790_000_000_001,
    },
    {
      path: "docs/elements/bar.md",
      status: "modified",
      kind: "element",
      slug: "elements/bar",
      renamedFrom: null,
      readAt: 1_790_000_000_002,
    },
  ],
  diff: "diff --git a/docs/elements/bar.md b/docs/elements/bar.md\n+new line\n",
  // What Rust's `git_diff` answers beside these files, written out rather than computed here.
  summary: "ontology snapshot: +1 concept, ~1 updated (capabilities/foo, elements/bar)",
  counts: { added: 1, modified: 1, deleted: 0, renamed: 0, total: 2 },
};

const HISTORY = [
  {
    shortHash: "abc1234",
    hash: "abc1234def5678",
    subject: "ontology snapshot: +1 concept (capabilities/foo)",
    relativeTime: "2 hours ago",
    isoTime: "2026-07-23T10:00:00+09:00",
    files: [
      {
        path: "docs/capabilities/foo.md",
        status: "added",
        kind: "capability",
        slug: "capabilities/foo",
        renamedFrom: null,
      },
    ],
  },
];

/** What one step actually wrote — the patch from `git show`. */
const COMMIT_PATCH = [
  "diff --git a/docs/capabilities/foo.md b/docs/capabilities/foo.md",
  "index 05d74bf..e04bf82 100644",
  "--- a/docs/capabilities/foo.md",
  "+++ b/docs/capabilities/foo.md",
  "@@ -0,0 +1 @@",
  "+한 줄 새로 씀",
  "",
].join("\n");

function installDesktopGit({
  status = STATUS_WITH_CHANGES,
  diff = DIFF_WITH_CHANGES,
  history = HISTORY,
  snapshot = { committed: true, subject: "s", summary: "s", push: null },
  pushOnly = { pushed: true, upstreamSet: true, message: null, guidance: null },
  init = {
    initialized: true,
    reason: null,
    repoRoot: "/repo",
    branch: "main",
    changedCount: 3,
  },
  setRemote = {
    ok: true,
    remote: "origin",
    url: "git@github.com:me/repo.git",
    replaced: null,
  },
  probe = { installed: true, version: "git version 2.49.0" },
  // `git_fetch` answers with a code now, not a sentence: only the screen knows the
  // reader's language, and only the screen already holds `ahead`/`behind`.
  fetch = { ok: true, upstream: "origin/main", ahead: 2, behind: 0, summary: "remote-diverged" },
  pull = { ok: true, upstream: "origin/main", changedFiles: 1 },
  /** The whole document at a point in time; `null` means unreadable whole, so the reader draws hunks. */
  documentDiff = null as unknown,
  restore = (args: Record<string, unknown>) => ({
    restored: true,
    path: args.relativePath,
    source: args.source,
    previousStatus: "modified",
  }),
}: {
  status?: unknown;
  diff?: unknown;
  history?: unknown;
  snapshot?: unknown;
  pushOnly?: unknown;
  init?: unknown;
  setRemote?: unknown;
  probe?: unknown;
  fetch?: unknown;
  pull?: unknown;
  restore?: unknown;
  documentDiff?: unknown;
} = {}) {
  tauriApiMock.runtimeAvailable = true;
  tauriApiMock.invoke.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
    if (command === "git_status") return typeof status === "function" ? status() : status;
    if (command === "git_diff") return typeof diff === "function" ? diff() : diff;
    if (command === "git_commit_diff") return { count: 0, files: [], diff: COMMIT_PATCH };
    if (command === "git_history")
      return typeof history === "function"
        ? history(Number(args?.limit ?? 0), (args?.path as string | undefined) ?? undefined)
        : history;
    if (command === "git_snapshot") return snapshot;
    if (command === "git_push_only") return typeof pushOnly === "function" ? pushOnly(args) : pushOnly;
    if (command === "git_init") return init;
    if (command === "git_set_remote") return setRemote;
    if (command === "git_probe") return probe;
    if (command === "git_fetch") return fetch;
    if (command === "git_pull") return typeof pull === "function" ? pull(args) : pull;
    if (command === "git_restore_file")
      return typeof restore === "function" ? restore(args ?? {}) : restore;
    if (command === "git_document_diff")
      return typeof documentDiff === "function" ? documentDiff(args ?? {}) : documentDiff;
    throw new Error(`unexpected command: ${command}`);
  });
}

function snapshotInvokeCalls() {
  return tauriApiMock.invoke.mock.calls.filter(([command]) => command === "git_snapshot");
}

describe("AtlasGitPanel without git on the computer", () => {
  it("shows the install guide instead of an empty workbench", async () => {
    installDesktopGit({ probe: { installed: false, version: null } });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    expect(await screen.findByTestId("atlas-git-not-installed")).toBeInTheDocument();
    expect(screen.getByTestId("atlas-git-panel")).toHaveAttribute("data-stage", "not-installed");
  });
});

describe("AtlasGitPanel desktop", () => {
  it("shows the kind-grouped change summary and recent history", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    // The timeline's uncommitted section: a heading that names the group without a count, then a
    // row per changed document named by its concept, with no kind label.
    const pendingHead = (await screen.findAllByTestId("atlas-git-section")).find(
      (section) => section.getAttribute("data-section") === "pending",
    );
    expect(pendingHead).toHaveTextContent(/^커밋 안 한 변경$/);
    const rows = screen.getAllByTestId("atlas-git-change-row");
    expect(rows.map((row) => row.textContent).join(" ")).toMatch(/foo[\s\S]*bar|bar[\s\S]*foo/);
    expect(rows.map((row) => row.textContent).join(" ")).not.toContain("capability");
    // The document with changed lines opens by default, whole, with its path named once.
    expect(await screen.findByTestId("atlas-git-diff-pre")).toHaveTextContent("new line");
    expect(screen.getByTestId("atlas-git-change-groups")).toHaveTextContent("docs/elements/bar.md");

    // A step row reads in human language; the hash and the raw subject stay in the detail.
    const step = screen.getByTestId("atlas-git-history-item");
    expect(step).toHaveTextContent("추가 1");
    expect(step).toHaveTextContent("capabilities/foo");
    // The hash belongs to the detail, not the row, or the why column is pushed out.
    expect(step).not.toHaveTextContent("abc1234");
    expect(step).not.toHaveTextContent("ontology snapshot");

    // The raw text does not disappear — the detail's headline carries it as the audit
    // trail (its title), while the words on screen are the reader's.
    fireEvent.click(step);
    await screen.findByTestId("atlas-git-history-detail");
    expect(screen.getByTestId("atlas-git-detail-headline")).toHaveAttribute(
      "title",
      "ontology snapshot: +1 concept (capabilities/foo)",
    );
    // A short id to copy, never the forty-character hash as text.
    expect(screen.getByTestId("atlas-git-detail-hash")).toHaveTextContent(/^abc1234$/);
  });

  it("localizes step time from the ISO instant and falls back to the raw bridge text", async () => {
    const nowMs = Date.parse("2026-08-24T12:00:00.000Z");
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(nowMs);
    const isoTime = new Date(nowMs - 2 * 60 * 60 * 1_000).toISOString();
    installDesktopGit({
      // Steps only here carry a relative time; shared ones sit under a day label.
      status: { ...STATUS_WITH_CHANGES, aheadIdsCut: false, aheadHashes: ["localized-time", "fallback-time"] },
      history: [
        {
          ...HISTORY[0],
          hash: "localized-time",
          shortHash: "localiz",
          isoTime,
          relativeTime: "RAW ENGLISH TIME",
        },
        {
          ...HISTORY[0],
          hash: "fallback-time",
          shortHash: "fallbac",
          isoTime: "not-an-iso-instant",
          relativeTime: "RAW FALLBACK TIME",
        },
      ],
    });
    try {
      renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

      const steps = await screen.findAllByTestId("atlas-git-history-item");
      expect(steps[0]).toHaveTextContent("2시간 전");
      expect(steps[0]).not.toHaveTextContent("RAW ENGLISH TIME");
      expect(steps[1]).toHaveTextContent("RAW FALLBACK TIME");

      fireEvent.click(steps[0]);
      const detail = await screen.findByTestId("atlas-git-history-detail");
      // The instant is machine-readable on the `<time>`, and the text is a local date.
      expect(detail.querySelector("time")).toHaveAttribute("datetime", isoTime);
      expect(detail).not.toHaveTextContent(isoTime);
      // The selected row beside it carries the relative time; the detail says it once, as a date.
      expect(detail).not.toHaveTextContent("2시간 전");
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("rebases localized step time when a snapshot refreshes the workspace", async () => {
    let nowMs = Date.parse("2026-08-24T12:00:00.000Z");
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => nowMs);
    const isoTime = new Date(nowMs - 2 * 60 * 60 * 1_000).toISOString();
    installDesktopGit({
      status: { ...STATUS_WITH_CHANGES, aheadIdsCut: false, aheadHashes: [HISTORY[0].hash] },
      history: () => [
        {
          ...HISTORY[0],
          isoTime,
          relativeTime: "RAW ENGLISH TIME",
        },
      ],
    });

    try {
      renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
      expect(await screen.findByTestId("atlas-git-history-item")).toHaveTextContent("2시간 전");

      nowMs += 3 * 60 * 60 * 1_000;
      fireEvent.click(screen.getByTestId("atlas-git-snapshot-button"));
      fireEvent.click(await screen.findByTestId("atlas-git-confirm-button"));

      await waitFor(() =>
        expect(screen.getByTestId("atlas-git-history-item")).toHaveTextContent("5시간 전"),
      );
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("does NOT invoke git_snapshot before the explicit confirm click", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    const snapshotButton = await screen.findByTestId("atlas-git-snapshot-button");
    expect(snapshotInvokeCalls()).toHaveLength(0);

    fireEvent.click(snapshotButton);
    // The confirm step merely opened — still 0 invokes.
    expect(await screen.findByTestId("atlas-git-confirm-step")).toBeInTheDocument();
    expect(snapshotInvokeCalls()).toHaveLength(0);

    fireEvent.click(screen.getByTestId("atlas-git-confirm-button"));
    await waitFor(() => expect(snapshotInvokeCalls()).toHaveLength(1));
    // push is opt-in, off by default.
    expect(snapshotInvokeCalls()[0][1]).toMatchObject({ vaultPath: "/repo/vault", push: false });
  });

  it("passes push:true only when the opt-in checkbox is explicitly checked", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    fireEvent.click(await screen.findByTestId("atlas-git-snapshot-button"));
    const checkbox = screen.getByTestId("atlas-git-push-optin");
    expect(checkbox).not.toBeChecked();
    fireEvent.click(checkbox);
    fireEvent.click(screen.getByTestId("atlas-git-confirm-button"));
    await waitFor(() => expect(snapshotInvokeCalls()).toHaveLength(1));
    expect(snapshotInvokeCalls()[0][1]).toMatchObject({ push: true });
  });

  it("disables the snapshot button and says all committed when there are no changes", async () => {
    installDesktopGit({
      status: { ...STATUS_WITH_CHANGES, changedCount: 0 },
      diff: { count: 0, files: [], diff: "" },
      history: HISTORY,
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    // Never removed: it stays on the track, inactive, and says why instead of acting.
    const button = await screen.findByTestId("atlas-git-snapshot-button");
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAccessibleName("커밋");
    expect(button).toHaveAccessibleDescription(/고친 문서가 없어요/);
  });

  it("names the documents it cannot compare instead of leaving them out in silence", async () => {
    const uncompared = ["a.secret.md", "b.secret.md", "c.secret.md", "d.secret.md"];
    installDesktopGit({
      status: { ...STATUS_WITH_CHANGES, changedCount: 0, uncompared },
      diff: { ...DIFF_WITH_CHANGES, count: 0, files: [], diff: "" },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    expect(await screen.findByTestId("atlas-git-uncompared")).toHaveTextContent(
      "a.secret.md, b.secret.md, c.secret.md, +1: 바뀌었는지 Atlas가 알 수 없어서, 여기서는 커밋하지 않아요.",
    );
  });

  it("offers a working start button — not a dead end — when the vault is outside a git repo", async () => {
    installDesktopGit({
      status: {
        initialized: false,
        repoRoot: null,
        branch: null,
        upstream: null,
        changedCount: 0,
        stagedOutsideVault: [],
      },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    // The defect on this screen was "guidance with nothing to press", so the
    // button's existence is itself the contract.
    // Scoped to the setup stage, since the title and undo line sit in its h1 and last line.
    await screen.findByTestId("atlas-git-not-initialized");
    const setup = screen.getByTestId("atlas-git-setup");
    expect(setup).toHaveTextContent("이 폴더는 아직 Git 저장소가 아니에요");
    expect(screen.getByTestId("atlas-git-init")).toBeEnabled();
    // Say what will be created, and how to undo it, before it is pressed.
    expect(setup).toHaveTextContent(".git");
    expect(setup).toHaveTextContent("그만두려면");
    expect(screen.queryByTestId("atlas-git-snapshot-button")).not.toBeInTheDocument();
  });

  it("never calls git_init on mount", async () => {
    installDesktopGit({
      status: {
        initialized: false,
        repoRoot: null,
        branch: null,
        upstream: null,
        changedCount: 0,
        stagedOutsideVault: [],
      },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-init");

    // Trust charter: a write command only after a user click. Reads (git_status) are fine.
    const writes = tauriApiMock.invoke.mock.calls.filter(
      ([cmd]) => cmd === "git_init" || cmd === "git_set_remote" || cmd === "git_snapshot",
    );
    expect(writes).toHaveLength(0);
  });

  it("calls git_init from the start button without chaining a commit", async () => {
    installDesktopGit({
      status: {
        initialized: false,
        repoRoot: null,
        branch: null,
        upstream: null,
        changedCount: 0,
        stagedOutsideVault: [],
      },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    fireEvent.click(await screen.findByTestId("atlas-git-init"));

    await waitFor(() =>
      expect(
        tauriApiMock.invoke.mock.calls.filter(([cmd]) => cmd === "git_init"),
      ).toHaveLength(1),
    );
    // init only inits — an automatic commit is the real charter violation.
    expect(
      tauriApiMock.invoke.mock.calls.filter(([cmd]) => cmd === "git_snapshot"),
    ).toHaveLength(0);
  });

  it("asks for a remote address in place when there is no remote", async () => {
    installDesktopGit({
      // No `origin` at all: the one state the address form belongs to.
      status: { ...STATUS_WITH_CHANGES, upstream: null, hasOrigin: false, detached: false },
      diff: { count: 0, files: [], diff: "" },
      history: HISTORY,
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    // The fact sits in the remote plate, and the input opens on demand.
    const plate = await screen.findByTestId("atlas-git-remote-state");
    expect(plate).toHaveAttribute("data-remote-state", "no-remote");
    // The input is not there yet — it does not sit there permanently.
    expect(screen.queryByTestId("atlas-git-remote-setup")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("atlas-git-remote-toggle"));
    expect(screen.getByTestId("atlas-git-remote-setup")).toBeInTheDocument();

    // An empty input cannot be submitted.
    expect(screen.getByTestId("atlas-git-remote-submit")).toBeDisabled();

    fireEvent.change(screen.getByTestId("atlas-git-remote-input"), {
      target: { value: "git@github.com:me/repo.git" },
    });
    fireEvent.click(screen.getByTestId("atlas-git-remote-submit"));

    await waitFor(() =>
      expect(
        tauriApiMock.invoke.mock.calls.filter(([cmd]) => cmd === "git_set_remote"),
      ).toHaveLength(1),
    );
    // Registering an address is not sending — the user has to press send separately.
    expect(
      tauriApiMock.invoke.mock.calls.filter(([cmd]) => cmd === "git_snapshot"),
    ).toHaveLength(0);
  });

  it("shows no address field when an upstream exists", async () => {
    installDesktopGit({
      status: STATUS_WITH_CHANGES,
      diff: { count: 0, files: [], diff: "" },
      history: HISTORY,
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-panel");
    expect(screen.queryByTestId("atlas-git-remote-setup")).not.toBeInTheDocument();
  });

  it("opens the pending changes by default when there is something to commit", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    expect(await screen.findByTestId("atlas-git-diff-pre")).toHaveTextContent("new line");
    // The changed document the reader shows is the selected row of the uncommitted section.
    const shown = screen
      .getAllByTestId("atlas-git-change-row")
      .filter((row) => row.getAttribute("aria-current") === "true");
    // The row marks what the detail shows, not a pressed button; siblings use `aria-expanded`.
    expect(shown).toHaveLength(1);
    expect(shown[0]).toHaveTextContent("bar");
    expect(screen.queryByTestId("atlas-git-diff-toggle")).toBeNull();
    expect(screen.queryByTestId("atlas-git-history-tab")).toBeNull();
  });

  it("shows a selected step's changed files and raw commit text", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-steps");
    fireEvent.click(screen.getByTestId("atlas-git-history-item"));

    // Files are a **different lens** — identity (title, hash) stays and only the presentation changes.
    fireEvent.click(await screen.findByTestId("atlas-git-lens-files"));

    // Changed files — the "what". If history named only concepts, a step that
    // touched non-concept files would vanish from the screen entirely.
    const files = await screen.findAllByTestId("atlas-git-commit-file");
    expect(files.map((element) => element.textContent).join(" ")).toContain(
      "docs/capabilities/foo.md",
    );

    // Changed content — the "how". Raw rather than summarised, so it matches what the terminal shows.
    const patch = await screen.findByTestId("atlas-git-commit-diff");
    expect(patch).toHaveTextContent("한 줄 새로 씀");

    // And **the noise is not shown**. `diff --git`, `index`, `---` and `+++` all
    // say one thing — the file name — so the four fold into one heading line.
    // Without this assertion, the next person could revert the parser unnoticed.
    expect(patch.textContent).not.toContain("diff --git");
    expect(patch.textContent).not.toContain("index 05d74bf");
    // The files lens uses the uncommitted pane's reader: one header, then the lines in prose.
    expect(patch).toHaveTextContent("추가된 줄:");
  });

  it("drops a late git show response for the previously selected step", async () => {
    const newer = {
      ...HISTORY[0],
      shortHash: "def5678",
      hash: "def5678abc1234",
      subject: "newer snapshot",
      files: [
        {
          path: "docs/elements/newer.md",
          status: "modified" as const,
          kind: "element",
          slug: "elements/newer",
          renamedFrom: null,
        },
      ],
    };
    let resolveOlder!: (value: unknown) => void;
    let resolveNewer!: (value: unknown) => void;
    const older = new Promise<unknown>((resolve) => {
      resolveOlder = resolve;
    });
    const newerResult = new Promise<unknown>((resolve) => {
      resolveNewer = resolve;
    });

    installDesktopGit({ history: [HISTORY[0], newer] });
    const standardInvoke = tauriApiMock.invoke.getMockImplementation()!;
    tauriApiMock.invoke.mockImplementation((command: string, args?: { hash?: string }) => {
      if (command === "git_commit_diff") {
        return args?.hash === newer.hash ? newerResult : older;
      }
      return standardInvoke(command);
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    const steps = await screen.findAllByTestId("atlas-git-history-item");
    fireEvent.click(steps[0]);
    await waitFor(() =>
      expect(
        tauriApiMock.invoke.mock.calls.filter(([command]) => command === "git_commit_diff"),
      ).toHaveLength(1),
    );
    fireEvent.click(steps[1]);
    await waitFor(() =>
      expect(
        tauriApiMock.invoke.mock.calls.filter(([command]) => command === "git_commit_diff"),
      ).toHaveLength(2),
    );

    await act(async () => {
      resolveNewer({
        count: 1,
        files: [],
        diff: "diff --git a/docs/elements/newer.md b/docs/elements/newer.md\n@@ -0,0 +1 @@\n+newer result\n",
      });
      await Promise.resolve();
    });
    expect(await screen.findByTestId("atlas-git-commit-diff")).toHaveTextContent("newer result");

    await act(async () => {
      resolveOlder({
        count: 1,
        files: [],
        diff: "diff --git a/docs/capabilities/older.md b/docs/capabilities/older.md\n@@ -0,0 +1 @@\n+older stale result\n",
      });
      await Promise.resolve();
    });
    expect(screen.getByTestId("atlas-git-commit-diff")).toHaveTextContent("newer result");
    expect(screen.getByTestId("atlas-git-commit-diff")).not.toHaveTextContent("older stale result");
  });

  it("always lists commit history instead of hiding it behind a tab", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    const steps = await screen.findByTestId("atlas-git-steps");
    expect(steps).toHaveTextContent("capabilities/foo");
  });

  it("opens a step with a short id that names and copies the full hash", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    await screen.findByTestId("atlas-git-steps");
    fireEvent.click(screen.getByTestId("atlas-git-history-item"));
    await screen.findByTestId("atlas-git-history-detail");
    const hash = screen.getByTestId("atlas-git-detail-hash");
    expect(hash).toHaveTextContent(/^abc1234$/);
    // The full id stays reachable: the control's name carries it, and a press copies it.
    expect(hash).toHaveAccessibleName(expect.stringContaining("abc1234def5678"));
  });

  it("has no close button in the destination and uses the title as the page headline", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-panel");

    // A destination has no close; leaving is going elsewhere on the rail.
    expect(screen.queryByTestId("atlas-git-close")).not.toBeInTheDocument();
    // Named "Git" in both locales; the trademark policy permits naming the software used.
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Git");
  });
});

/** Setup and workbench shapes, split by whether the screen can record right now. */
describe("AtlasGitPanel setup mode", () => {
  it("uses one setup frame for both pre-connection states", async () => {
    // ① in the app, but no folder
    tauriApiMock.runtimeAvailable = true;
    const noVault = renderPanel(<AtlasGitPanel vaultPath={null} />);
    expect(await screen.findByTestId("atlas-git-setup")).toHaveAttribute(
      "data-setup-state",
      "no-vault",
    );
    noVault.unmount();

    // ② app plus folder, but not yet recording
    installDesktopGit({
      status: {
        initialized: false,
        repoRoot: null,
        branch: null,
        upstream: null,
        changedCount: 0,
        stagedOutsideVault: [],
      },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    // loading is a centred wait; the setup frame only appears once the answer is known.
    await waitFor(() =>
      expect(screen.getByTestId("atlas-git-setup")).toHaveAttribute(
        "data-setup-state",
        "not-initialized",
      ),
    );
  });

  it("loading is a centred wait", async () => {
    installDesktopGit();
    tauriApiMock.invoke.mockImplementation(async (command: string) => {
      if (command === "git_probe") return { installed: true, version: "git version 2.49.0" };
      return new Promise(() => {});
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    expect(await screen.findByTestId("atlas-git-loading")).toHaveAttribute("role", "status");
    expect(screen.queryByTestId("atlas-git-setup")).not.toBeInTheDocument();
  });

  it("sends a folderless app user to the folder picker, not the download", async () => {
    // A user already in the app must never be told to get the app.
    tauriApiMock.runtimeAvailable = true;
    renderPanel(<AtlasGitPanel vaultPath={null} />);

    expect(await screen.findByTestId("atlas-git-pick-vault")).toBeInTheDocument();
    expect(tauriApiMock.invoke).not.toHaveBeenCalled();
  });

  it("shows a three-step ladder without the optional remote step", async () => {
    tauriApiMock.runtimeAvailable = true;
    renderPanel(<AtlasGitPanel vaultPath={null} />);

    const ladder = await screen.findByTestId("atlas-git-ladder");
    const steps = ladder.querySelectorAll("li");
    expect(steps).toHaveLength(3);
    // Without a folder the app has not reached the folder step yet; the rest are still ahead.
    expect(steps[0]).toHaveAttribute("data-step-state", "done");
    expect(steps[1]).toHaveAttribute("data-step-state", "current");
    expect(steps[2]).toHaveAttribute("data-step-state", "todo");
    expect(ladder).not.toHaveTextContent("푸시");
  });

  it("marks the third ladder step current before recording starts", async () => {
    installDesktopGit({
      status: {
        initialized: false,
        repoRoot: null,
        branch: null,
        upstream: null,
        changedCount: 0,
        stagedOutsideVault: [],
      },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    const ladder = await screen.findByTestId("atlas-git-ladder");
    const steps = ladder.querySelectorAll("li");
    expect(steps[0]).toHaveAttribute("data-step-state", "done");
    expect(steps[1]).toHaveAttribute("data-step-state", "done");
    expect(steps[2]).toHaveAttribute("data-step-state", "current");
  });

  it("offers a retry in place after a read failure", async () => {
    tauriApiMock.runtimeAvailable = true;
    tauriApiMock.invoke.mockRejectedValue("not a git repository");
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    expect(await screen.findByTestId("atlas-git-load-error")).toBeInTheDocument();
    const retry = screen.getByTestId("atlas-git-retry");
    tauriApiMock.invoke.mockReset();
    tauriApiMock.invoke.mockImplementation(async (command: string) => {
      if (command === "git_status") return STATUS_WITH_CHANGES;
      if (command === "git_diff") return DIFF_WITH_CHANGES;
      if (command === "git_history") return HISTORY;
      throw new Error(`unexpected command: ${command}`);
    });
    fireEvent.click(retry);

    expect(await screen.findByTestId("atlas-git-workbench")).toBeInTheDocument();
  });

  it("replaces the setup frame with the workbench once connected", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    expect(await screen.findByTestId("atlas-git-workbench")).toBeInTheDocument();
    expect(screen.queryByTestId("atlas-git-setup")).not.toBeInTheDocument();
    expect(screen.queryByTestId("atlas-git-ladder")).not.toBeInTheDocument();
  });
});

describe("AtlasGitPanel empty workbench", () => {
  it("keeps the workbench columns when everything is committed", async () => {
    // One workbench shape: with nothing uncommitted only the list's top row is absent.
    installDesktopGit({
      status: { ...STATUS_WITH_CHANGES, changedCount: 0 },
      diff: { count: 0, files: [], diff: "" },
      history: HISTORY,
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    const workbench = await screen.findByTestId("atlas-git-workbench");
    expect(workbench).toHaveAttribute("data-shape", "decide");
    // Commit history is still in the list.
    expect(screen.getByTestId("atlas-git-history-item")).toBeInTheDocument();
    // Only the uncommitted rows are missing.
    expect(screen.queryByTestId("atlas-git-change-row")).toBeNull();
    // The detail column is alive — the default selection is the most recent commit.
    expect(screen.getByTestId("atlas-git-evidence")).toBeInTheDocument();
  });

  it("says nothing is edited once, on the zero station, with no empty heading in the list", async () => {
    installDesktopGit({
      status: { ...STATUS_WITH_CHANGES, changedCount: 0 },
      diff: { count: 0, files: [], diff: "" },
      history: HISTORY,
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    const station = await screen.findByTestId("git-track-station-pending");
    expect(station).toHaveTextContent("0 고친 문서");
    expect(station.querySelector("[data-state-mark]")).toBeNull();
    expect(screen.queryByText("모두 커밋했어요")).toBeNull();
    const sections = screen.getAllByTestId("atlas-git-section").map((section) => section.getAttribute("data-section"));
    expect(sections).not.toContain("pending");
  });

  it("renders sentences, not message keys, on the commit button and result", async () => {
    installDesktopGit({
      snapshot: {
        committed: true,
        reason: null,
        commitHash: "abc",
        subject: "s",
        summary: "s",
        counts: { added: 1, modified: 1, deleted: 0, renamed: 0, total: 2 },
        files: [],
        stagedOutsideVault: [],
        push: null,
      },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    const button = await screen.findByTestId("atlas-git-snapshot-button");
    expect(button).toHaveAccessibleName("커밋");
    expect(button).not.toHaveTextContent(/\d|atlasGit/);

    fireEvent.click(button);
    fireEvent.click(screen.getByTestId("atlas-git-confirm-button"));
    const result = await screen.findByTestId("atlas-git-snapshot-result");
    expect(result).toHaveTextContent("2개 커밋했어요");
    expect(result).not.toHaveTextContent("atlasGit");
  });
});

describe("AtlasGitPanel remote actions Fetch, Pull and Push", () => {
  it("says each divergence count once, on its station, and leaves the presses as verbs", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    expect(await screen.findByTestId("atlas-git-remote-push")).not.toHaveTextContent(/\d/);
    expect(screen.getByTestId("atlas-git-remote-pull")).not.toHaveTextContent(/\d/);
    expect(screen.getByTestId("git-track-station-unpushed")).toHaveAccessibleName("2 커밋, 이 컴퓨터에만");
    expect(screen.getByTestId("git-track-station-remote")).toHaveAccessibleName("1 커밋, 원격에만");
    expect(screen.queryByTestId("atlas-git-divergence")?.textContent ?? "").not.toMatch(/\d/);
  });

  it.each([
    { vaultPath: "/repo/vault", caption: "이 폴더 밖도 바뀔 수 있어요" },
    { vaultPath: "/repo", caption: null },
  ])("names Pull's reach under it only in a subfolder vault ($vaultPath)", async ({ vaultPath, caption }) => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath={vaultPath} />);
    await screen.findByTestId("atlas-git-remote-pull");
    if (caption) expect(screen.getByTestId("atlas-git-remote-pull-caption")).toHaveTextContent(caption);
    else expect(screen.queryByTestId("atlas-git-remote-pull-caption")).toBeNull();
  });

  it("predicts the commit title from the summary git_diff answers with the list", async () => {
    installDesktopGit({ diff: { ...DIFF_WITH_CHANGES, summary: "ontology snapshot: as Rust words it" } });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-snapshot-button"));
    const input = await screen.findByTestId("atlas-git-message-input");
    expect(input).toHaveAttribute("placeholder", "ontology snapshot: as Rust words it");
  });

  it("draws no commit control before git_diff answers", async () => {
    let answerDiff: (reply: unknown) => void = () => undefined;
    installDesktopGit({ diff: () => new Promise((resolve) => (answerDiff = resolve)) });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await waitFor(() =>
      expect(tauriApiMock.invoke.mock.calls.some(([command]) => command === "git_status")).toBe(true),
    );
    expect(screen.queryByTestId("atlas-git-snapshot-button")).toBeNull();
    await act(async () => answerDiff(DIFF_WITH_CHANGES));
    expect(await screen.findByTestId("atlas-git-snapshot-button")).toBeInTheDocument();
  });

  it("sends a typed commit title to git unchanged", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-snapshot-button"));
    const input = await screen.findByTestId("atlas-git-message-input");
    fireEvent.change(input, { target: { value: "fix: 왜 고쳤는지" } });
    fireEvent.click(screen.getByTestId("atlas-git-confirm-button"));
    await waitFor(() => {
      const call = tauriApiMock.invoke.mock.calls.find(([c]) => c === "git_snapshot");
      expect(call?.[1]).toMatchObject({ message: "fix: 왜 고쳤는지" });
    });
  });

  it("keeps Pull and Push enabled when there is nothing to do", async () => {
    // The shown counts may be stale, so pressing is how to find out there is nothing to do.
    installDesktopGit({
      status: { ...STATUS_WITH_CHANGES, ahead: 0, behind: 0 },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    expect(await screen.findByTestId("atlas-git-remote-pull")).toBeEnabled();
    expect(screen.getByTestId("atlas-git-remote-push")).toBeEnabled();
    expect(screen.getByTestId("atlas-git-remote-pull")).not.toHaveAttribute("aria-disabled");
    expect(screen.getByTestId("atlas-git-remote-push")).not.toHaveAttribute("aria-disabled");
    // Read before any Fetch this session: the fact is the last check's, without success ink.
    const fact = screen.getByTestId("atlas-git-divergence");
    expect(fact).toHaveTextContent("이 컴퓨터와 같아요");
    expect(fact).toHaveTextContent("마지막 확인 기준");
    expect(fact).toHaveAttribute("data-stale", "true");
    expect(fact.querySelector("[class*='status-success']")).toBeNull();
  });

  it("names the repository-wide Pull and does not invent unknown counts", async () => {
    installDesktopGit({ status: { ...STATUS_WITH_CHANGES, ahead: null, behind: null } });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    expect(await screen.findByRole("button", { name: /^풀/ })).toBeEnabled();
    expect(screen.getByTestId("atlas-git-remote-pull")).not.toHaveTextContent(/\d/);
    // Unknown counts claim nothing: no "same as this computer", no check mark.
    expect(screen.queryByTestId("atlas-git-divergence")).toBeNull();
    expect(screen.getByTestId("atlas-git-counts-unknown")).toHaveTextContent("아직 확인하지 않았어요");
  });

  it.each([
    { ahead: null, behind: null, hint: "푸시할 커밋 수를 아직 몰라요. 다시 확인을 누르면 읽어 와요" },
    { ahead: 0, behind: 1, hint: "마지막으로 확인한 원격 기준 푸시할 커밋이 없어요" },
  ])("describes Push for ahead=$ahead and behind=$behind", async ({ ahead, behind, hint }) => {
    installDesktopGit({
      status: { ...STATUS_WITH_CHANGES, changedCount: 0, ahead, behind },
      diff: { count: 0, files: [], diff: "" },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    const button = await screen.findByTestId("atlas-git-remote-push");
    fireEvent.focus(button);
    expect(await screen.findByTestId("atlas-git-remote-push-hint")).toHaveTextContent(hint);
  });

  it("describes the repository-wide Pull on keyboard focus", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    const button = await screen.findByTestId("atlas-git-remote-pull");
    fireEvent.focus(button);
    await screen.findByTestId("atlas-git-remote-pull-hint");
    expect(button).toHaveAccessibleDescription(/저장소 전체 파일이 바뀔 수 있어요/);
  });

  it("marks the unpushed range in the list", async () => {
    installDesktopGit({ status: { ...STATUS_WITH_CHANGES, ahead: 1, behind: 2, aheadIdsCut: false, aheadHashes: [HISTORY[0].hash] } });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    const sections = await screen.findAllByTestId("atlas-git-section");
    const unpushed = sections.find((element) => element.getAttribute("data-section") === "unpushed");
    // The heading names the group in the track's words; the station counts it.
    expect(unpushed).toHaveTextContent(/^이 컴퓨터에만$/);
    // Steps that exist only on the remote are not in local history: their row opens what Pull
    // would touch, the whole repository, and pulls nothing itself.
    fireEvent.click(screen.getByTestId("atlas-git-behind-row"));
    expect(await screen.findByTestId("atlas-git-pull-scope")).toHaveTextContent("저장소 전체 · 풀이 바꿀 수 있는 곳");
    expect(tauriApiMock.invoke.mock.calls.filter(([command]) => command === "git_pull")).toHaveLength(0);
  });

  /*
   * Two commits only here: the newer touches this folder, the other only a folder outside it, so
   * the folder's list holds one of them above an older commit the upstream already has.
   */
  const UNPUSHED_HERE = { ...HISTORY[0], shortHash: "29007b5", hash: "29007b5".padEnd(40, "0"), subject: "docs(order): note the retry" };
  const PUSHED = { ...HISTORY[0], shortHash: "c8918dc", hash: "c8918dc".padEnd(40, "0"), subject: "feat(billing): export the tax file" };
  const OUTSIDE_ONLY = "678a4a8".padEnd(40, "0");

  it("marks a listed commit pushed or not by its id and counts the one outside this folder", async () => {
    installDesktopGit({
      status: {
        ...STATUS_WITH_CHANGES,
        ahead: 2,
        behind: 1,
        aheadIdsCut: false, aheadHashes: [UNPUSHED_HERE.hash, OUTSIDE_ONLY],
        aheadWithoutMerges: 2,
        aheadInFolder: 1,
      },
      history: [UNPUSHED_HERE, PUSHED],
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-remote-push-caption");
    const stretches = screen
      .getAllByTestId("atlas-git-history-item")
      .map((row) => [row.textContent?.includes("tax file") ? "pushed" : "here", row.getAttribute("data-stretch")]);
    expect(stretches).toEqual([
      ["here", "unpushed"],
      ["pushed", "shared"],
    ]);
    expect(screen.getByTestId("atlas-git-remote-push-caption")).toHaveTextContent("이 폴더 밖 커밋 1개도 보내요");
    // The station counts two; the list under its heading holds the listed one and names the other.
    expect(screen.getByTestId("git-track-station-unpushed")).toHaveTextContent("2");
    expect(screen.getByTestId("atlas-git-outside-row")).toHaveTextContent("이 폴더 밖 파일만 바꾼 커밋 1개");
    expect(screen.getByTestId("atlas-git-remote-push")).not.toHaveTextContent("이 폴더 밖");
    expect(screen.getByTestId("atlas-git-remote-push")).toHaveAccessibleName(/이 폴더 밖 커밋 1개도 보내요/);
  });

  it("from an older bridge without ids claims no listed commit and says the count may reach outside", async () => {
    installDesktopGit({ status: { ...STATUS_WITH_CHANGES, ahead: 2, behind: 1 }, history: [UNPUSHED_HERE, PUSHED] });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    expect(await screen.findByTestId("atlas-git-remote-push-caption")).toHaveTextContent("이 폴더 밖 커밋도 보낼 수 있어요");
    for (const row of screen.getAllByTestId("atlas-git-history-item")) {
      expect(row).toHaveAttribute("data-stretch", "commits");
    }
  });

  it("a station press selects the first row of its stretch, and only that station is current", async () => {
    installDesktopGit({
      status: { ...STATUS_WITH_CHANGES, ahead: 2, behind: 1, aheadIdsCut: false, aheadHashes: [UNPUSHED_HERE.hash, OUTSIDE_ONLY] },
      history: [UNPUSHED_HERE, PUSHED],
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    const station = await screen.findByTestId("git-track-station-unpushed");
    fireEvent.click(station);
    const selected = await waitFor(() => {
      const row = screen.getAllByTestId("atlas-git-history-item").find((item) => item.getAttribute("aria-expanded") === "true");
      expect(row).toBeDefined();
      return row!;
    });
    expect(selected).toHaveTextContent(/note the retry/i);
    expect(selected).toHaveFocus();
    const current = ["pending", "unpushed", "remote"].filter(
      (id) => screen.getByTestId(`git-track-station-${id}`).getAttribute("aria-current") === "true",
    );
    expect(current).toEqual(["unpushed"]);

    fireEvent.click(screen.getByTestId("git-track-station-remote"));
    await waitFor(() => expect(screen.getByTestId("atlas-git-behind-row")).toHaveAttribute("aria-current", "true"));
    expect(screen.getByTestId("git-track-station-unpushed")).not.toHaveAttribute("aria-current");
  });

  it("a station controls its timeline section only while the timeline draws it", async () => {
    installDesktopGit({
      status: { ...STATUS_WITH_CHANGES, ahead: 1, behind: 0, aheadIdsCut: false, aheadHashes: [OUTSIDE_ONLY], aheadWithoutMerges: 1, aheadInFolder: 0 },
      history: [PUSHED],
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    const station = await screen.findByTestId("git-track-station-unpushed");
    expect(station).toHaveTextContent("1");
    expect(station).not.toHaveAttribute("aria-controls");
    expect(screen.getByTestId("git-track-station-pending")).toHaveAttribute("aria-controls", "atlas-git-timeline-pending");
    // The list names it under its heading, a fact with nothing to open.
    expect(screen.getByTestId("atlas-git-outside-row")).toHaveTextContent("이 폴더 밖 파일만 바꾼 커밋 1개");
    // Every commit only here lies outside the folder's list: the press lands on Push, their action.
    fireEvent.click(station);
    expect(screen.getByTestId("atlas-git-remote-push")).toHaveFocus();
  });

  it("calls git_fetch only when Fetch is pressed", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    const buttonElement = await screen.findByTestId("atlas-git-remote-fetch");
    const before = tauriApiMock.invoke.mock.calls.filter(([c]) => c === "git_fetch");
    expect(before).toHaveLength(0);
    fireEvent.click(buttonElement);
    await waitFor(() =>
      expect(
        tauriApiMock.invoke.mock.calls.filter(([c]) => c === "git_fetch"),
      ).toHaveLength(1),
    );
  });

  it("translates a fetch result code into a readable sentence", async () => {
    // Rust writes no sentence. The only place that picks one knows the reader's
    // language, and it already holds the ahead/behind counts too.
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-remote-fetch"));
    await waitFor(() => expect(screen.getByText(/로컬 커밋 2개/)).toBeInTheDocument());
    expect(screen.queryByText(/remote-diverged/)).toBeNull();
  });

  it("does not read unknown counts after a fetch as nothing to send or receive", async () => {
    installDesktopGit({ fetch: { ok: true, upstream: "origin/main", ahead: null, behind: null, summary: "remote-uncounted" } });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-remote-fetch"));
    await waitFor(() => expect(screen.getByText(/몇 개 다른지는 알 수 없어요/)).toBeInTheDocument());
    expect(screen.queryByText(/커밋 0개/)).toBeNull();
  });

  it("calls git_pull when Pull is pressed", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-remote-pull"));
    await waitFor(() =>
      expect(
        tauriApiMock.invoke.mock.calls.filter(([c]) => c === "git_pull"),
      ).toHaveLength(1),
    );
    // Counted files in the reader's language, never a line of git's own output.
    expect(await screen.findByTestId("atlas-git-remote-notice")).toHaveTextContent("저장소에서 파일 1개가 바뀌었어요");
  });

  it("names the files a pull would replace and never reads as pulled", async () => {
    installDesktopGit({ pull: { ok: false, inWay: [".env", "build/", "메모 1.md"] } });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-remote-pull"));
    const error = await screen.findByTestId("atlas-git-remote-error");
    expect(error).toHaveTextContent("풀하지 않았어요");
    expect(error).toHaveTextContent(".env, build/, 메모 1.md");
    expect(screen.queryByTestId("atlas-git-remote-notice")).toBeNull();
  });

  it("names five of many files in the way of a pull and counts the rest", async () => {
    installDesktopGit({ pull: { ok: false, inWay: ["a", "b", "c", "d", "e", "f", "g"] } });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-remote-pull"));
    expect(await screen.findByTestId("atlas-git-remote-error")).toHaveTextContent(/: a, b, c, d, e, \+2$/);
  });

  it("keeps Push enabled without pending changes to send existing commits", async () => {
    installDesktopGit({
      status: { ...STATUS_WITH_CHANGES, changedCount: 0, ahead: 2, behind: 0 },
      diff: { count: 0, files: [], diff: "" },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    const push = await screen.findByTestId("atlas-git-remote-push");
    expect(push).not.toBeDisabled();
    fireEvent.click(push);
    await waitFor(() => {
      const calls = tauriApiMock.invoke.mock.calls.filter(([c]) => c === "git_push_only");
      expect(calls).toHaveLength(1);
      expect(calls[0][1]).toMatchObject({ expectedBranch: "main", expectedUpstream: "origin/main", setUpstream: false });
    });
  });

  it("omits the three remote buttons when there is no remote", async () => {
    installDesktopGit({
      status: {
        ...STATUS_WITH_CHANGES,
        upstream: null,
        ahead: null,
        behind: null,
        hasOrigin: false,
        detached: false,
      },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-remote-state");
    expect(screen.queryByTestId("atlas-git-remote-fetch")).toBeNull();
    expect(screen.queryByTestId("atlas-git-remote-pull")).toBeNull();
    expect(screen.queryByTestId("atlas-git-remote-push")).toBeNull();
  });
});

describe("AtlasGitPanel step rows name concepts", () => {
  // Concepts come from per-commit kind and slug, never from parsing the subject.
  const GRAPH = {
    nodes: [
      {
        id: "capability:foo",
        title: "Foo Capability",
        display: "첫 실행 안내",
        kind: "capability",
        projectIds: [],
        evidenceIds: ["capabilities/foo"],
        hasOwnDocument: true,
        agentSlug: "capabilities/foo",
        ref: null,
        lastApprovedAt: "",
        lastApprovedBy: "",
        summary: null,
      },
    ],
    edges: [],
  } as unknown as NonNullable<Parameters<typeof AtlasGitPanel>[0]["graph"]>;

  const HISTORY_WITH_FILES = [
    {
      shortHash: "abc1234",
      hash: "abc1234def5678",
      subject: "fix: 사람이 직접 쓴 커밋 제목이라 파싱으로는 못 읽는다",
      relativeTime: "2 hours ago",
      isoTime: "2026-07-23T10:00:00+09:00",
      files: [
        {
          path: "docs/capabilities/foo.md",
          status: "modified",
          kind: "capability",
          slug: "capabilities/foo",
          renamedFrom: null,
        },
      ],
    },
  ];

  it("leads a step row with concept names, not the commit title", async () => {
    installDesktopGit({ history: HISTORY_WITH_FILES });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" graph={GRAPH} />);
    await screen.findByTestId("atlas-git-steps");
    const step = screen.getByTestId("atlas-git-history-item");
    expect(step).toHaveTextContent("첫 실행 안내");
    // The raw text does not disappear — the line below still distinguishes that step.
    expect(step).toHaveTextContent("사람이 직접 쓴 커밋 제목");
  });

  it("shows one full name and counts the rest for three or more concepts", async () => {
    // Two slots would cut both names to a few characters when a third stands behind them.
    const node = (id: string, display: string) => ({
      ...GRAPH.nodes[0],
      id: `capability:${id}`,
      display,
      evidenceIds: [`capabilities/${id}`],
      agentSlug: `capabilities/${id}`,
    });
    const file = (id: string) => ({ path: `docs/capabilities/${id}.md`, status: "modified", kind: "capability", slug: `capabilities/${id}`, renamedFrom: null });
    const graph = { nodes: [node("a", "에이전트 접근 권한"), node("b", "에이전트 실행 게이트"), node("c", "세 번째")], edges: [] } as unknown as typeof GRAPH;
    installDesktopGit({ history: [{ ...HISTORY_WITH_FILES[0], files: [file("a"), file("b"), file("c")] }] });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" graph={graph} />);
    await screen.findByTestId("atlas-git-steps");
    const step = screen.getByTestId("atlas-git-history-item");
    expect(step).toHaveTextContent("에이전트 접근 권한");
    expect(step).not.toHaveTextContent("에이전트 실행 게이트");
    expect(step).toHaveTextContent("외 2건");
  });

  it("shows one full name and counts the other when two names do not fit", async () => {
    const node = (id: string, display: string) => ({
      ...GRAPH.nodes[0],
      id: `capability:${id}`,
      display,
      evidenceIds: [`capabilities/${id}`],
      agentSlug: `capabilities/${id}`,
    });
    const file = (id: string) => ({ path: `docs/capabilities/${id}.md`, status: "modified", kind: "capability", slug: `capabilities/${id}`, renamedFrom: null });
    // jsdom lays nothing out, so the painted width is stood in for: a name longer than eight
    // characters overflows its box, the way the pair below did in the installed app.
    const scroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollWidth");
    const client = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", { configurable: true, get() { return (this as HTMLElement).hasAttribute("data-step-concept-name") ? ((this as HTMLElement).textContent ?? "").length * 10 : 0; } });
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get() { return (this as HTMLElement).hasAttribute("data-step-concept-name") ? 80 : 0; } });
    const restore = () => {
      if (scroll) Object.defineProperty(HTMLElement.prototype, "scrollWidth", scroll);
      if (client) Object.defineProperty(HTMLElement.prototype, "clientWidth", client);
    };
    const long = { nodes: [node("a", "아틀라스 자기 볼트"), node("b", "저장된 별자리 목록")], edges: [] } as unknown as typeof GRAPH;
    installDesktopGit({ history: [{ ...HISTORY_WITH_FILES[0], files: [file("a"), file("b")] }] });
    const view = renderPanel(<AtlasGitPanel vaultPath="/repo/vault" graph={long} />);
    await screen.findByTestId("atlas-git-steps");
    let step = screen.getByTestId("atlas-git-history-item");
    expect(step).toHaveTextContent("아틀라스 자기 볼트");
    expect(step).not.toHaveTextContent("저장된 별자리 목록");
    expect(step).toHaveTextContent("외 1건");
    view.unmount();

    // Two short names still both stand.
    const short = { nodes: [node("a", "동료의 추억"), node("b", "사람의 작업대")], edges: [] } as unknown as typeof GRAPH;
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" graph={short} />);
    await screen.findByTestId("atlas-git-steps");
    step = screen.getByTestId("atlas-git-history-item");
    expect(step).toHaveTextContent("동료의 추억");
    expect(step).toHaveTextContent("사람의 작업대");
    restore();
  });

  it("invents no concept for a step that touched only non-concept files", async () => {
    installDesktopGit({
      history: [
        {
          ...HISTORY_WITH_FILES[0],
          files: [
            {
              path: "README.md",
              status: "modified",
              kind: null,
              slug: "README",
              renamedFrom: null,
            },
          ],
        },
      ],
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" graph={GRAPH} />);
    await screen.findByTestId("atlas-git-steps");
    expect(screen.getByTestId("atlas-git-history-item")).not.toHaveTextContent("첫 실행 안내");
  });
});

describe("AtlasGitPanel selected concept properties and neighbours", () => {
  const EGO_GRAPH = {
    nodes: [
      {
        id: "capability:foo",
        title: "Foo",
        display: "첫 실행 안내",
        kind: "capability",
        projectIds: ["project:atlas"],
        evidenceIds: ["capabilities/foo"],
        hasOwnDocument: true,
        agentSlug: "capabilities/foo",
        ref: null,
        lastApprovedAt: "",
        lastApprovedBy: "",
        summary: "첫 실행에서 볼트를 만들어 준다",
      },
      {
        id: "project:atlas",
        title: "Atlas",
        display: "아틀라스",
        kind: "project",
        projectIds: [],
        evidenceIds: ["atlas"],
        hasOwnDocument: true,
        agentSlug: "atlas",
        ref: null,
        lastApprovedAt: "",
        lastApprovedBy: "",
        summary: null,
      },
      {
        id: "domain:shell",
        title: "Shell",
        display: "온보딩·배포·앱 셸",
        kind: "domain",
        projectIds: [],
        evidenceIds: ["domains/shell"],
        hasOwnDocument: true,
        agentSlug: "domains/shell",
        ref: null,
        lastApprovedAt: "",
        lastApprovedBy: "",
        summary: null,
      },
    ],
    edges: [
      {
        id: "e1",
        from: "domain:shell",
        to: "capability:foo",
        type: "contains",
        projectIds: [],
        evidenceIds: [],
        lastApprovedAt: "",
        lastApprovedBy: "",
      },
    ],
  } as unknown as NonNullable<Parameters<typeof AtlasGitPanel>[0]["graph"]>;

  const HISTORY = [
    {
      shortHash: "abc1234",
      hash: "abc1234def5678",
      subject: "fix: 무언가 고쳤다",
      relativeTime: "2 hours ago",
      isoTime: "2026-07-23T10:00:00+09:00",
      files: [
        {
          path: "docs/capabilities/foo.md",
          status: "modified",
          kind: "capability",
          slug: "capabilities/foo",
          renamedFrom: null,
        },
      ],
    },
  ];

  it("shows the concept's properties and neighbours in place when a step expands", async () => {
    installDesktopGit({ history: HISTORY });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" graph={EGO_GRAPH} />);
    await screen.findByTestId("atlas-git-steps");
    fireEvent.click(screen.getByTestId("atlas-git-history-item"));
    const facts = await screen.findByTestId("atlas-git-concept-facts");
    // The owning domain comes from the belongsTo neighbours — 「Belongs to」 has to be listed.
    expect(facts).toHaveTextContent("상위 항목");

    // The facts carry the project and the agent reference the node already has; the summary is
    // the document's first line in the reader, so it is not repeated here.
    expect(facts).not.toHaveTextContent("첫 실행에서 볼트를 만들어 준다");
    expect(facts).toHaveTextContent("아틀라스");
    expect(facts).toHaveTextContent("capabilities/foo");
    expect(facts).toHaveTextContent("에이전트에게 알려줄 이름");
    expect(facts).not.toHaveTextContent("에이전트 이름");

    // Relations are **names, not counts** — 「1」 cannot say what the 1 is — and each is a press.
    const neighbors = screen.getAllByTestId("atlas-git-ego-neighbor");
    expect(neighbors.map((element) => element.textContent).join(" ")).toContain("온보딩·배포·앱 셸");
    expect(facts.textContent?.match(/온보딩·배포·앱 셸/g)).toHaveLength(1);
    expect(facts.querySelector("svg circle[r], svg line")).toBeNull();

    // No Domain row when the domain is a Belongs-to neighbour.
    expect(facts).not.toHaveTextContent("도메인");

    // A person's sentence is the headline; the concept names are the chips, not a second title.
    expect(screen.getByTestId("atlas-git-detail-headline")).toHaveTextContent(/^무언가 고쳤다$/);
    expect(screen.queryByTestId("atlas-git-detail-byline")).toBeNull();
  });

  it("omits the concept card without a loaded graph", async () => {
    installDesktopGit({ history: HISTORY });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-steps");
    fireEvent.click(screen.getByTestId("atlas-git-history-item"));
    expect(screen.queryByTestId("atlas-git-concept-facts")).toBeNull();
  });
});

describe("AtlasGitPanel two-column selection", () => {
  it("shows a selected commit's detail on the right", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    // The default is uncommitted (there are changes) — no detail yet.
    await screen.findAllByTestId("atlas-git-change-row");
    expect(screen.queryByTestId("atlas-git-history-detail")).toBeNull();

    fireEvent.click(screen.getByTestId("atlas-git-history-item"));
    expect(await screen.findByTestId("atlas-git-history-detail")).toHaveTextContent("abc1234");
    // Choosing a commit releases the uncommitted row — the two never open at once.
    // An unselected row carries no attribute at all: `aria-current="false"` is
    // noise that tells a screen reader "not current" for no reason (WAI-ARIA: the
    // default is false).
    for (const row of screen.getAllByTestId("atlas-git-change-row")) expect(row).not.toHaveAttribute("aria-current");
  });

  it("shows the pending changes again when the uncommitted row is reselected", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-history-item"));
    await screen.findByTestId("atlas-git-history-detail");

    fireEvent.click(screen.getAllByTestId("atlas-git-change-row").find((row) => row.textContent?.includes("bar"))!);
    expect(await screen.findByTestId("atlas-git-diff-pre")).toHaveTextContent("new line");
    expect(screen.queryByTestId("atlas-git-history-detail")).toBeNull();
  });

  it("omits the uncommitted row when there is nothing to commit", async () => {
    installDesktopGit({
      status: { ...STATUS_WITH_CHANGES, changedCount: 0 },
      diff: { count: 0, files: [], diff: "" },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-steps");
    expect(screen.queryByTestId("atlas-git-change-row")).toBeNull();
  });
});

describe("AtlasGitPanel changes without git", () => {
  // This session's changes come from the per-vault baseline, independent of git, on desktop too.
  const CHANGESET = {
    total: 4,
    addedConcepts: 1,
    changedConcepts: 2,
    removedConcepts: 0,
    addedRelations: 1,
    removedRelations: 0,
    touched: ["a", "b", "c"],
  } satisfies GraphChanges;

  it("shows recent changes in a folder without git", async () => {
    installDesktopGit({
      status: {
        initialized: false,
        repoRoot: null,
        branch: null,
        upstream: null,
        changedCount: 0,
        stagedOutsideVault: [],
        ahead: null,
        behind: null,
      },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" sessionChangeset={CHANGESET} />);
    const summary = await screen.findByTestId("atlas-git-session-changes");
    expect(summary).toHaveTextContent("개념 추가 1");
    expect(summary).toHaveTextContent("개념 수정 2");
  });

  it("says nothing changed only once that is known", async () => {
    installDesktopGit({ status: { initialized: false, repoRoot: null, branch: null, upstream: null, changedCount: 0, stagedOutsideVault: [], ahead: null, behind: null } });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" sessionChangeset={null} />);
    const unknown = await screen.findByTestId("atlas-git-session-changes");
    expect(unknown).not.toHaveTextContent(koMessages.atlasGit.sessionNoChanges);
    cleanup();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" sessionChangeset={{ ...CHANGESET, total: 0, addedConcepts: 0, changedConcepts: 0, addedRelations: 0, touched: [] }} />);
    expect(await screen.findByTestId("atlas-git-session-changes")).toHaveTextContent(koMessages.atlasGit.sessionNoChanges);
  });

  it("names git on the setup screen", async () => {
    installDesktopGit({
      status: {
        initialized: false,
        repoRoot: null,
        branch: null,
        upstream: null,
        changedCount: 0,
        stagedOutsideVault: [],
        ahead: null,
        behind: null,
      },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    // Before status arrives this is the loading frame, so wait for the connect button.
    expect(await screen.findByTestId("atlas-git-init")).toHaveTextContent("Git 저장소 만들기");
    expect(screen.getByTestId("atlas-git-setup")).toHaveTextContent("이 폴더는 아직 Git 저장소가 아니에요");
  });
});

describe("AtlasGitPanel full history", () => {
  const step = (n: number) => ({
    shortHash: `s${n.toString().padStart(6, "0")}`,
    hash: `s${n.toString().padStart(6, "0")}${"0".repeat(33)}`,
    subject: `docs: step ${n}`,
    relativeTime: `${n} hours ago`,
    isoTime: new Date(Date.parse("2026-09-19T08:00:00Z") - n * 3_600_000).toISOString(),
    files: [],
  });
  const forty = Array.from({ length: 40 }, (_, i) => step(i + 1));

  it("loads longer history from a show-more row after the first ten", async () => {
    installDesktopGit({ history: (limit: number) => forty.slice(0, limit) });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    await screen.findByTestId("atlas-git-workbench");
    await waitFor(() => expect(screen.getAllByTestId("atlas-git-history-item")).toHaveLength(10));
    expect(screen.queryByTestId("atlas-git-history-end")).toBeNull();

    fireEvent.click(screen.getByTestId("atlas-git-history-more"));
    await waitFor(() => expect(screen.getAllByTestId("atlas-git-history-item")).toHaveLength(20));
    // Only history is re-read — the status and diff already on screen are not asked for again.
    const historyLimits = tauriApiMock.invoke.mock.calls
      .filter(([command]) => command === "git_history")
      .map(([, args]) => (args as { limit: number }).limit);
    expect(Math.max(...historyLimits)).toBeGreaterThan(20);
    expect(snapshotInvokeCalls()).toHaveLength(0);
  });

  it("marks the first commit instead of show-more when history is complete", async () => {
    installDesktopGit({ history: (limit: number) => forty.slice(0, Math.min(limit, 3)) });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    await screen.findByTestId("atlas-git-workbench");
    await waitFor(() => expect(screen.getAllByTestId("atlas-git-history-item")).toHaveLength(3));
    expect(screen.queryByTestId("atlas-git-history-more")).toBeNull();
    expect(screen.getByTestId("atlas-git-history-end")).toHaveTextContent("첫 커밋");
  });
});

describe("AtlasGitPanel automatic titles with a graph", () => {
  const GRAPH = {
    nodes: [
      {
        id: "domain:orders",
        title: "Orders",
        display: "주문",
        kind: "domain",
        projectIds: [],
        evidenceIds: ["domains/orders"],
        hasOwnDocument: true,
        agentSlug: "domains/orders",
        ref: null,
        lastApprovedAt: "",
        lastApprovedBy: "",
        summary: null,
      },
    ],
    edges: [],
  } as unknown as NonNullable<Parameters<typeof AtlasGitPanel>[0]["graph"]>;

  const AUTO_STEP = [
    {
      shortHash: "auto123",
      hash: "auto123def5678",
      subject: "ontology snapshot: ~1 updated (domains/orders)",
      relativeTime: "2 hours ago",
      isoTime: "2026-09-19T06:00:00.000Z",
      files: [
        { path: "domains/orders.md", status: "modified", kind: "domain", slug: "domains/orders", renamedFrom: null },
      ],
    },
  ];

  it("uses readable text in the step row and detail title, keeping the raw subject in a small detail line", async () => {
    installDesktopGit({ history: AUTO_STEP });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" graph={GRAPH} />);

    const row = await screen.findByTestId("atlas-git-history-item");
    expect(row).toHaveTextContent("주문");
    expect(row).toHaveTextContent("수정 1");
    expect(row).not.toHaveTextContent("ontology snapshot");

    fireEvent.click(row);
    const detail = await screen.findByTestId("atlas-git-history-detail");
    // The headline names the step the way its row does — by concept — and the reason in
    // the reader's words sits under it.
    const headline = screen.getByTestId("atlas-git-detail-headline");
    expect(headline).toHaveTextContent("주문");
    expect(headline).not.toHaveTextContent("ontology snapshot");
    expect(screen.getByTestId("atlas-git-detail-byline")).toHaveTextContent("수정 1");
    // The audit trail stays: the raw subject is the headline's title, not body text.
    expect(headline).toHaveAttribute("title", "ontology snapshot: ~1 updated (domains/orders)");
    expect(detail).not.toHaveTextContent("ontology snapshot");
  });
});

describe("AtlasGitPanel follows the folder while open", () => {
  it("rereads status on vault-changed without writing", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-workbench");
    await waitFor(() => expect(tauriEventMock.listen).toHaveBeenCalledWith("vault-changed", expect.any(Function)));

    const before = tauriApiMock.invoke.mock.calls.filter(([c]) => c === "git_status").length;
    act(() => {
      for (const handler of tauriEventMock.handlers) handler({ payload: null });
    });
    await waitFor(() =>
      expect(tauriApiMock.invoke.mock.calls.filter(([c]) => c === "git_status").length).toBeGreaterThan(before),
    );
    expect(snapshotInvokeCalls()).toHaveLength(0);
    expect(tauriApiMock.invoke.mock.calls.filter(([c]) => c === "git_init")).toHaveLength(0);
  });

  it("follows a change notice received during a write once the write ends", async () => {
    // The commit's own re-read misses a save made while it ran, so the deferred notice must follow.
    let finishSnapshot = (_: unknown) => {};
    const pending = new Promise((resolve) => {
      finishSnapshot = resolve;
    });
    installDesktopGit({ snapshot: pending });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-workbench");
    await waitFor(() =>
      expect(tauriEventMock.listen).toHaveBeenCalledWith("vault-changed", expect.any(Function)),
    );

    fireEvent.click(await screen.findByTestId("atlas-git-snapshot-button"));
    fireEvent.click(await screen.findByTestId("atlas-git-confirm-button"));
    await waitFor(() => expect(snapshotInvokeCalls()).toHaveLength(1));

    const statusCalls = () =>
      tauriApiMock.invoke.mock.calls.filter(([c]) => c === "git_status").length;
    const before = statusCalls();
    // The debounce window (FOLLOW_DEBOUNCE_MS) elapses *while the commit is still running*:
    // fake only the timer the notice schedules and run it, instead of sleeping past it.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await act(async () => {
        for (const handler of tauriEventMock.handlers) handler({ payload: null });
        await vi.runOnlyPendingTimersAsync();
      });
    } finally {
      vi.useRealTimers();
    }
    expect(statusCalls(), "status must not be read during a write").toBe(before);

    await act(async () => {
      finishSnapshot({ committed: true, subject: "s", summary: "s", push: null });
      await pending;
    });
    // The commit's own re-read is one; the deferred notice is the second.
    await waitFor(() => expect(statusCalls()).toBeGreaterThanOrEqual(before + 2));
  });

  it("does not subscribe to the watcher while no folder is open", async () => {
    renderPanel(<AtlasGitPanel vaultPath={null} />);
    await waitFor(() =>
      expect(screen.getByTestId("atlas-git-panel")).toHaveAttribute("data-stage", "no-vault"),
    );
    expect(tauriEventMock.listen).not.toHaveBeenCalled();
  });
});

describe("AtlasGitPanel single-document revert", () => {
  /*
   * Discard says the lines are unrecoverable, restore says the result stays uncommitted; both
   * name the untouched documents, and nothing runs before the confirm click.
   */
  const restoreCalls = () =>
    tauriApiMock.invoke.mock.calls.filter(([command]) => command === "git_restore_file");

  it("confirms a discard with lines lost and documents kept, writing nothing before the click", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-change-groups");

    const rows = screen.getAllByTestId("atlas-git-change-row");
    const bar = rows.find((row) => row.textContent?.includes("bar"));
    expect(bar).toBeTruthy();
    fireEvent.click(bar!);

    fireEvent.click(await screen.findByTestId("atlas-git-discard"));
    const step = await screen.findByTestId("atlas-git-discard-step");
    expect(step).toHaveTextContent("1줄 추가");
    expect(step).toHaveTextContent("되찾을 수 없어요");
    expect(step).toHaveTextContent("커밋 안 한 변경 1개");
    expect(restoreCalls()).toHaveLength(0);

    fireEvent.click(screen.getByTestId("atlas-git-discard-confirm"));
    await waitFor(() => expect(restoreCalls()).toHaveLength(1));
    expect(restoreCalls()[0][1]).toEqual({
      vaultPath: "/repo/vault",
      relativePath: "docs/elements/bar.md",
      source: "HEAD",
      over: { readAt: 1_790_000_000_002 },
    });
    expect(await screen.findByTestId("atlas-git-restore-notice")).toHaveTextContent("버렸어요");
    expect(snapshotInvokeCalls()).toHaveLength(0);
  });

  it.each([
    ["gone from the disk", null, "마지막 커밋 내용으로 돌아와요", "되찾을 수 없어요"],
    // `git rm --cached` drops the document from the index and leaves the edited file.
    ["still on the disk", 1_790_000_000_002, "되찾을 수 없어요", "4줄 삭제"],
  ])("says what a discard loses for a deleted document %s", async (_, readAt, said, unsaid) => {
    installDesktopGit({
      diff: {
        ...DIFF_WITH_CHANGES,
        files: [{ ...DIFF_WITH_CHANGES.files[1]!, status: "deleted", readAt }],
        diff: "diff --git a/docs/elements/bar.md b/docs/elements/bar.md\n-a\n-b\n-c\n-d\n",
      } as never,
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-discard"));
    const step = await screen.findByTestId("atlas-git-discard-step");
    expect(step).toHaveTextContent(said);
    expect(step).not.toHaveTextContent(unsaid);
  });

  it("counts no lines on a restore over edits to a document only the index dropped", async () => {
    installDesktopGit({
      diff: {
        ...DIFF_WITH_CHANGES,
        files: [{ ...DIFF_WITH_CHANGES.files[0]!, status: "deleted" }],
        diff: "diff --git a/docs/capabilities/foo.md b/docs/capabilities/foo.md\n-a\n-b\n-c\n-d\n",
      } as never,
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-history-item"));
    fireEvent.click(await screen.findByTestId("atlas-git-lens-files"));
    fireEvent.click(await screen.findByTestId("atlas-git-restore"));
    const step = await screen.findByTestId("atlas-git-restore-step");
    expect(step).toHaveTextContent("커밋하지 않은 변경이 있는데, 그것도 같이 사라져요");
    expect(step).not.toHaveTextContent("4줄 삭제");
  });

  it("puts the discard control in the document header at readable size and touch floor", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-change-groups");
    const rows = screen.getAllByTestId("atlas-git-change-row");
    fireEvent.click(rows.find((row) => row.textContent?.includes("bar"))!);

    const discard = await screen.findByTestId("atlas-git-discard");
    // The same 32px text-body step as the restore door and every confirm pair.
    expect(discard.className).toContain("text-body");
    expect(discard.className).not.toContain("text-caption");
    // In the reader's header, beside the document's name, path and +/− counts.
    const header = screen.getByTestId("atlas-git-change-groups");
    expect(header.contains(discard), "the discard control must sit in the reader header").toBe(true);
    expect(header).toHaveTextContent("docs/elements/bar.md");
  });

  it("omits discard for a never-committed document, where discard would delete it", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-change-groups");
    const rows = screen.getAllByTestId("atlas-git-change-row");
    const foo = rows.find((row) => row.textContent?.includes("foo"));
    fireEvent.click(foo!);
    await waitFor(() => expect(screen.queryByTestId("atlas-git-discard")).toBeNull());
  });

  it("says that a document already has the version's text, and keeps the commit open", async () => {
    installDesktopGit({
      diff: { count: 0, files: [], diff: "" },
      restore: (args: Record<string, unknown>) => ({ restored: false, path: args.relativePath, source: args.source, previousStatus: null }),
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-history-item"));
    fireEvent.click(await screen.findByTestId("atlas-git-restore"));
    fireEvent.click(await screen.findByTestId("atlas-git-restore-confirm"));
    const notice = await screen.findByTestId("atlas-git-restore-notice");
    expect(notice).toHaveTextContent("docs/capabilities/foo.md 문서는 이미 이 커밋 시점 내용과 같아요. 바뀐 것은 없어요.");
    expect(notice).not.toHaveTextContent("커밋하지 않은 변경");
    expect(screen.getByTestId("atlas-git-history-detail")).toBeInTheDocument();
  });

  it("does not call a restore an uncommitted change when it gave the last committed text", async () => {
    installDesktopGit({
      restore: (args: Record<string, unknown>) => ({ restored: true, uncommitted: false, path: args.relativePath, source: args.source, previousStatus: "modified" }),
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-history-item"));
    fireEvent.click(await screen.findByTestId("atlas-git-restore"));
    fireEvent.click(await screen.findByTestId("atlas-git-restore-confirm"));
    const notice = await screen.findByTestId("atlas-git-restore-notice");
    expect(notice).toHaveTextContent("커밋할 것은 없어요");
    expect(notice).not.toHaveTextContent("커밋하지 않은 변경");
    expect(screen.getByTestId("atlas-git-history-detail")).toBeInTheDocument();
  });

  it("restores a document to a commit, saying the result stays uncommitted and passing the hash unchanged", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-history-item"));
    await screen.findByTestId("atlas-git-history-detail");
    fireEvent.click(screen.getByTestId("atlas-git-lens-files"));

    fireEvent.click(await screen.findByTestId("atlas-git-restore"));
    const step = await screen.findByTestId("atlas-git-restore-step");
    expect(step).toHaveTextContent("docs/capabilities/foo.md");
    expect(step).toHaveTextContent("커밋하지는 않아요");
    // The document is uncommitted and the diff carries no lines for it, as past the diff ceiling:
    // the loss is still said, and Discard cannot bring it back.
    expect(step).toHaveTextContent("커밋하지 않은 변경이 있는데, 그것도 같이 사라져요");
    expect(step).toHaveTextContent("버리기를 눌러도 돌아오지 않아요");
    expect(step).not.toHaveTextContent("마음이 바뀌면 버리기로");
    expect(restoreCalls()).toHaveLength(0);

    fireEvent.click(screen.getByTestId("atlas-git-restore-confirm"));
    await waitFor(() => expect(restoreCalls()).toHaveLength(1));
    expect(restoreCalls()[0][1]).toEqual({
      vaultPath: "/repo/vault",
      relativePath: "docs/capabilities/foo.md",
      source: "abc1234def5678",
      over: { readAt: 1_790_000_000_001 },
    });
    expect(await screen.findByTestId("atlas-git-restore-notice")).toHaveTextContent("되돌렸어요");
    // The result of what was just done is on screen: the "now" row is selected with this
    // document chosen, so the restored lines are what the right column reads.
    await waitFor(() =>
      expect(
        screen.getAllByTestId("atlas-git-change-row").find((row) => row.getAttribute("aria-current") === "true"),
      ).toHaveTextContent("foo"),
    );
    expect(screen.getByTestId("atlas-git-change-groups")).toHaveTextContent("docs/capabilities/foo.md");
  });

  it("leaves a document that changed after the page read it, says so and reads it again", async () => {
    installDesktopGit({
      restore: () => {
        throw new Error("restore-changed-since");
      },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-change-groups");
    const rows = screen.getAllByTestId("atlas-git-change-row");
    fireEvent.click(rows.find((row) => row.textContent?.includes("bar"))!);
    fireEvent.click(await screen.findByTestId("atlas-git-discard"));
    const diffReads = () => tauriApiMock.invoke.mock.calls.filter(([command]) => command === "git_diff").length;
    const before = diffReads();
    fireEvent.click(await screen.findByTestId("atlas-git-discard-confirm"));

    expect(await screen.findByTestId("atlas-git-restore-error")).toHaveTextContent("다른 프로그램이 문서를 고쳤어요");
    await waitFor(() => expect(diffReads()).toBeGreaterThan(before));
  });

  it("rejects a version with another identity and says the document is unchanged", async () => {
    installDesktopGit({
      restore: () => {
        throw new Error("restore-identity-mismatch: slug domains/orders -> domains/order");
      },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-history-item"));
    await screen.findByTestId("atlas-git-history-detail");
    fireEvent.click(screen.getByTestId("atlas-git-lens-files"));
    fireEvent.click(await screen.findByTestId("atlas-git-restore"));
    fireEvent.click(await screen.findByTestId("atlas-git-restore-confirm"));

    const error = await screen.findByTestId("atlas-git-restore-error");
    expect(error).toHaveTextContent("신원");
    expect(error).toHaveTextContent("문서는 바뀌지 않았어요");
    // The confirm step stays open: the person can read why and choose again.
    expect(screen.getByTestId("atlas-git-restore-step")).toBeInTheDocument();
  });

  /*
   * Two documents whose paths differ only by folder share a slug tail (`matchNodeId`); the
   * restore door must reach only the chosen one.
   */
  const SAME_TAIL_GRAPH = {
    nodes: [
      {
        id: "domain:orders",
        title: "Orders domain",
        display: "주문 영역",
        kind: "domain",
        projectIds: [],
        evidenceIds: ["domains/orders"],
        hasOwnDocument: true,
        agentSlug: "domains/orders",
        ref: null,
        lastApprovedAt: "",
        lastApprovedBy: "",
        summary: null,
      },
      {
        id: "capability:orders",
        title: "Orders capability",
        display: "주문 받기",
        kind: "capability",
        projectIds: [],
        evidenceIds: ["capabilities/orders"],
        hasOwnDocument: true,
        agentSlug: "capabilities/orders",
        ref: null,
        lastApprovedAt: "",
        lastApprovedBy: "",
        summary: null,
      },
    ],
    edges: [],
  } as unknown as NonNullable<Parameters<typeof AtlasGitPanel>[0]["graph"]>;

  const SAME_TAIL_HISTORY = [
    {
      shortHash: "abc1234",
      hash: "abc1234def5678",
      subject: "ontology snapshot: 2 concepts",
      relativeTime: "2 hours ago",
      isoTime: "2026-07-23T10:00:00+09:00",
      files: [
        {
          path: "docs/domains/orders.md",
          status: "modified",
          kind: "domain",
          slug: "domains/orders",
          renamedFrom: null,
        },
        {
          path: "docs/capabilities/orders.md",
          status: "modified",
          kind: "capability",
          slug: "capabilities/orders",
          renamedFrom: null,
        },
      ],
    },
  ];

  it("reverts the selected concept's document when two paths share a suffix", async () => {
    installDesktopGit({ history: SAME_TAIL_HISTORY });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" graph={SAME_TAIL_GRAPH} />);
    fireEvent.click(await screen.findByTestId("atlas-git-history-item"));
    await screen.findByTestId("atlas-git-history-detail");

    const chips = await screen.findAllByTestId("atlas-git-concept-chip");
    expect(chips).toHaveLength(2);
    fireEvent.click(chips[1]!);

    fireEvent.click(await screen.findByTestId("atlas-git-restore"));
    expect(await screen.findByTestId("atlas-git-restore-step")).toHaveTextContent(
      "docs/capabilities/orders.md",
    );
    // Nothing uncommitted here goes with it, so Discard does undo the restore.
    expect(screen.getByTestId("atlas-git-restore-step")).toHaveTextContent("마음이 바뀌면 버리기로");
    fireEvent.click(screen.getByTestId("atlas-git-restore-confirm"));
    await waitFor(() => expect(restoreCalls()).toHaveLength(1));
    expect(restoreCalls()[0][1]).toMatchObject({
      relativePath: "docs/capabilities/orders.md",
    });
  });

  it("labels the chosen file's concept when two paths share a suffix", async () => {
    installDesktopGit({ history: SAME_TAIL_HISTORY });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" graph={SAME_TAIL_GRAPH} />);
    fireEvent.click(await screen.findByTestId("atlas-git-history-item"));
    await screen.findByTestId("atlas-git-history-detail");
    fireEvent.click(screen.getByTestId("atlas-git-lens-files"));

    const rows = await screen.findAllByTestId("atlas-git-commit-file");
    fireEvent.click(rows[1]!);
    const reader = await screen.findByTestId("atlas-git-commit-diff");
    expect(reader).toHaveTextContent("주문 받기");
    expect(reader).not.toHaveTextContent("주문 영역");
  });
});

describe("AtlasGitPanel single-document history", () => {
  /*
   * The detail lists other steps that touched the focused document; a row jumps there, reading
   * further pages when needed.
   */
  const step = (n: number, subject: string) => ({
    shortHash: `d${n.toString().padStart(6, "0")}`,
    hash: `d${n.toString().padStart(6, "0")}${"0".repeat(33)}`,
    subject,
    relativeTime: `${n} hours ago`,
    isoTime: new Date(Date.parse("2026-09-19T08:00:00Z") - n * 3_600_000).toISOString(),
    files: [
      { path: "docs/capabilities/foo.md", status: "modified", kind: "capability", slug: "capabilities/foo", renamedFrom: null },
    ],
  });
  // Thirty steps in the repository; the document changed in steps 1 and 25.
  const all = Array.from({ length: 30 }, (_, i) => step(i + 1, `docs: step ${i + 1}`));
  const forDocument = [all[0], all[24]];

  it("lists other commits to the document and loads the list down to a clicked one", async () => {
    installDesktopGit({
      history: (limit: number, path?: string) => (path ? forDocument.slice(0, limit) : all.slice(0, limit)),
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click((await screen.findAllByTestId("atlas-git-history-item"))[0]);
    await screen.findByTestId("atlas-git-history-detail");
    fireEvent.click(screen.getByTestId("atlas-git-lens-files"));

    const list = await screen.findByTestId("atlas-git-document-history");
    expect(list).toHaveTextContent("이 문서를 바꾼 다른 커밋");
    const rows = screen.getAllByTestId("atlas-git-document-step");
    expect(rows).toHaveLength(1);
    // The author's sentence, without its conventional-commit code.
    expect(rows[0]).toHaveTextContent("Step 25");
    expect(rows[0]).not.toHaveTextContent("docs:");
    // Scoped read: git was asked for this document's path.
    const scoped = tauriApiMock.invoke.mock.calls.filter(
      ([command, args]) => command === "git_history" && (args as { path?: string }).path === "docs/capabilities/foo.md",
    );
    expect(scoped.length).toBeGreaterThan(0);

    fireEvent.click(rows[0]);
    // Step 25 lies below the first ten; the list reads on until the row exists and is selected.
    await waitFor(
      () => {
        const selected = screen
          .getAllByTestId("atlas-git-history-item")
          .find((row) => row.getAttribute("aria-expanded") === "true");
        expect(selected).toHaveTextContent("Step 25");
      },
    );
    expect(screen.getByTestId("atlas-git-detail-headline")).toHaveTextContent(/^Step 25$/);
  });

  it("shows three other commits and expands the counted rest at once", async () => {
    const touched = [all[0], all[3], all[7], all[11], all[15], all[19]];
    installDesktopGit({
      history: (limit: number, path?: string) => (path ? touched.slice(0, limit) : all.slice(0, limit)),
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click((await screen.findAllByTestId("atlas-git-history-item"))[0]);
    await screen.findByTestId("atlas-git-history-detail");
    fireEvent.click(screen.getByTestId("atlas-git-lens-files"));

    await screen.findByTestId("atlas-git-document-history");
    expect(screen.getAllByTestId("atlas-git-document-step")).toHaveLength(3);
    const more = screen.getByTestId("atlas-git-document-history-more");
    expect(more).toHaveTextContent("2개 더 보기");
    fireEvent.click(more);
    expect(screen.getAllByTestId("atlas-git-document-step")).toHaveLength(5);
    expect(screen.getByTestId("atlas-git-document-history-more")).toHaveAttribute("aria-expanded", "true");
  });

  it("says when this is the only commit to the document", async () => {
    installDesktopGit({ history: (limit: number, path?: string) => (path ? [all[0]] : all.slice(0, limit)) });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click((await screen.findAllByTestId("atlas-git-history-item"))[0]);
    await screen.findByTestId("atlas-git-history-detail");
    fireEvent.click(screen.getByTestId("atlas-git-lens-files"));
    expect(await screen.findByTestId("atlas-git-document-history")).toHaveTextContent("이것뿐이에요");
    expect(screen.queryByTestId("atlas-git-document-step")).toBeNull();
  });
});

describe("AtlasGitPanel omits unusable controls", () => {
  it("omits restore for a file the commit deleted", async () => {
    installDesktopGit({
      history: [
        {
          shortHash: "del1234",
          hash: "del1234def5678",
          subject: "chore: retire the foo capability",
          relativeTime: "2 hours ago",
          isoTime: "2026-09-19T06:00:00.000Z",
          files: [
            { path: "docs/capabilities/foo.md", status: "deleted", kind: "capability", slug: "capabilities/foo", renamedFrom: null },
          ],
        },
      ],
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-history-item"));
    await screen.findByTestId("atlas-git-history-detail");
    fireEvent.click(screen.getByTestId("atlas-git-lens-files"));
    await screen.findByTestId("atlas-git-commit-file");
    expect(screen.queryByTestId("atlas-git-restore")).toBeNull();

  });

  it("omits discard for an uncommitted rename", async () => {
    installDesktopGit({
      diff: {
        count: 1,
        files: [
          { path: "docs/elements/baz.md", status: "renamed", kind: "element", slug: "elements/baz", renamedFrom: "docs/elements/bar.md" },
        ],
        diff: "",
        summary: "ontology snapshot: \u21921 renamed (elements/baz)",
        counts: { added: 0, modified: 0, deleted: 0, renamed: 1, total: 1 },
      },
      status: { ...STATUS_WITH_CHANGES, changedCount: 1 },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    // Something is edited, so the reader opens on it: the renamed document is the one row.
    expect(await screen.findAllByTestId("atlas-git-change-row")).toHaveLength(1);
    await waitFor(() => expect(screen.getByTestId("atlas-git-pending-pane")).toHaveTextContent("baz"));
    expect(screen.queryByTestId("atlas-git-discard")).toBeNull();
  });
});

describe("AtlasGitPanel keyboard list navigation", () => {
  it("moves between rows with arrow keys behind one tab stop", async () => {
    const steps = Array.from({ length: 3 }, (_, i) => ({
      shortHash: `k${i}000000`,
      hash: `k${i}${"0".repeat(38)}`,
      subject: `docs: step ${i}`,
      relativeTime: `${i + 1} hours ago`,
      isoTime: new Date(Date.parse("2026-09-19T08:00:00Z") - (i + 1) * 3_600_000).toISOString(),
      files: [],
    }));
    installDesktopGit({ history: steps });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    const rows = await screen.findAllByTestId("atlas-git-history-item");
    expect(rows).toHaveLength(3);

    const list = screen.getByTestId("atlas-git-steps");
    const stops = Array.from(list.querySelectorAll("button")).filter((b) => b.tabIndex === 0);
    expect(stops).toHaveLength(1);

    rows[0].focus();
    fireEvent.focus(rows[0]);
    fireEvent.keyDown(rows[0], { key: "ArrowDown" });
    await waitFor(() => expect(document.activeElement).toBe(rows[1]));
    fireEvent.keyDown(rows[1], { key: "End" });
    await waitFor(() => expect(document.activeElement).toBe(rows[2]));
    // A press is still the deliberate act: moving focus selected nothing.
    expect(rows[2]).toHaveAttribute("aria-expanded", "false");
  });
});

describe("AtlasGitPanel one reader at a time", () => {
  it("replaces the reader when another chip is chosen", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-diff-pre");
    const chips = screen.getAllByTestId("atlas-git-change-row");
    fireEvent.click(chips.find((c) => c.getAttribute("title")?.includes("foo"))!);
    await waitFor(() => expect(screen.getByTestId("atlas-git-change-groups")).toHaveTextContent("docs/capabilities/foo.md"));
    expect(screen.getAllByTestId("atlas-git-pending-pane")).toHaveLength(1);
    fireEvent.click(chips.find((c) => c.getAttribute("title")?.includes("bar"))!);
    await waitFor(() => expect(screen.getByTestId("atlas-git-change-groups")).toHaveTextContent("docs/elements/bar.md"));
    expect(screen.getAllByTestId("atlas-git-pending-pane")).toHaveLength(1);
  });
});

describe("AtlasGitPanel reader states what it renders", () => {
  /*
   * A document past the ceiling draws hunks, and a renamed document is asked for with its old
   * name, or git reports every line as added.
   */
  it("renders hunks and says why when a document exceeds the limit", async () => {
    installDesktopGit({
      documentDiff: () => ({ path: "docs/elements/bar.md", diff: "", untracked: false, tooLarge: true }),
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    const reader = await screen.findByTestId("atlas-git-diff-pre");
    await waitFor(() => expect(reader).toHaveTextContent("문서가 길어서"));
    // Said above the body, in the cut grammar: what follows is a fragment, not the document.
    expect(screen.getByTestId("atlas-git-doc-fragment")).toHaveTextContent("문서가 길어서");
    // The hunks are still drawn — they always hold the changed lines.
    expect(reader).toHaveTextContent("new line");
    expect(reader).not.toHaveTextContent("문서 전체를 읽지 못해");
  });

  it("says the change is too large when the vault's diff was dropped and the document cannot be read whole", async () => {
    const reads = new Map<unknown, (result: unknown) => void>();
    installDesktopGit({
      diff: { ...DIFF_WITH_CHANGES, diff: "", tooLarge: true },
      documentDiff: (args: Record<string, unknown>) => new Promise((resolve) => reads.set(args.relativePath, resolve)),
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-pending-pane");
    const chips = screen.getAllByTestId("atlas-git-change-row");
    fireEvent.click(chips.find((c) => c.getAttribute("title")?.includes("bar"))!);
    await waitFor(() => expect(reads.has("docs/elements/bar.md")).toBe(true));
    expect(screen.getByTestId("atlas-git-diff-pre")).not.toHaveTextContent("바뀐 내용이 너무 커서");

    await act(async () => {
      reads.get("docs/elements/bar.md")?.({ path: "docs/elements/bar.md", diff: "", untracked: false, tooLarge: true });
    });
    expect(screen.getByTestId("atlas-git-diff-pre")).toHaveTextContent("바뀐 내용이 너무 커서");
    expect(screen.getByTestId("atlas-git-diff-pre")).not.toHaveTextContent("새로 만든 문서라");
  });

  it.each([
    ["secretName", "비밀 값 의심"],
    ["notAFile", "텍스트가 아니어서"],
  ])("says why an edited file's text is not sent, %s, and never calls it new", async (withheld, words) => {
    installDesktopGit({
      diff: { ...DIFF_WITH_CHANGES, diff: "", withheld: ["docs/elements/bar.md"] },
      documentDiff: (args: Record<string, unknown>) => ({ path: args.relativePath, diff: "", untracked: false, tooLarge: false, withheld }),
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    const reader = await screen.findByTestId("atlas-git-diff-pre");
    await waitFor(() => expect(reader).toHaveTextContent(words));
    expect(reader).not.toHaveTextContent("새로 만든 문서라");
  });

  it("says a step's change is too large when that step's diff was dropped", async () => {
    installDesktopGit({
      documentDiff: () => ({ path: "docs/capabilities/foo.md", diff: "", untracked: false, tooLarge: true }),
    });
    const standardInvoke = tauriApiMock.invoke.getMockImplementation()!;
    tauriApiMock.invoke.mockImplementation((command: string, args?: Record<string, unknown>) =>
      command === "git_commit_diff"
        ? Promise.resolve({ count: 0, files: [], diff: "", tooLarge: true })
        : standardInvoke(command, args),
    );
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-steps");
    fireEvent.click(screen.getByTestId("atlas-git-history-item"));
    fireEvent.click(await screen.findByTestId("atlas-git-lens-files"));

    await waitFor(() => expect(screen.getByTestId("atlas-git-commit-diff")).toHaveTextContent("바뀐 내용이 너무 커서"));
  });

  it("asks for a renamed document with its old name", async () => {
    installDesktopGit({
      diff: {
        count: 1,
        files: [
          {
            path: "docs/elements/baz.md",
            status: "renamed",
            kind: "element",
            slug: "elements/baz",
            renamedFrom: "docs/elements/bar.md",
          },
        ],
        diff: "",
        summary: "ontology snapshot: \u21921 renamed (elements/baz)",
        counts: { added: 0, modified: 0, deleted: 0, renamed: 1, total: 1 },
      },
      documentDiff: (args: Record<string, unknown>) => ({
        path: args.relativePath,
        diff: `diff --git a/${String(args.relativePath)} b/${String(args.relativePath)}\n@@ -1,1 +1,1 @@\n unchanged body line\n`,
        untracked: false,
        tooLarge: false,
      }),
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-diff-pre");
    await waitFor(() => {
      const asked = tauriApiMock.invoke.mock.calls.filter(([command]) => command === "git_document_diff");
      expect(asked.length).toBeGreaterThan(0);
      expect((asked[asked.length - 1][1] as { previousPath?: string }).previousPath).toBe("docs/elements/bar.md");
    });
    expect(screen.getByTestId("atlas-git-diff-pre")).toHaveTextContent("unchanged body line");
    // A renamed document carries the name it had, in the reader's header.
    expect(screen.getByTestId("atlas-git-change-groups")).toHaveTextContent("docs/elements/bar.md");
  });
});

describe("AtlasGitPanel non-concept files", () => {
  it("does not render an ignore file's comment line as a title", async () => {
    installDesktopGit({
      diff: {
        count: 1,
        files: [
          { path: ".ontology-atlasignore", status: "modified", kind: null, slug: ".ontology-atlasignore", renamedFrom: null },
        ],
        diff: "",
        summary: "ontology snapshot: ~1 updated (.ontology-atlasignore)",
        counts: { added: 0, modified: 1, deleted: 0, renamed: 0, total: 1 },
      },
      documentDiff: () => ({
        path: ".ontology-atlasignore",
        diff: "diff --git a/.ontology-atlasignore b/.ontology-atlasignore\n@@ -1,2 +1,3 @@\n # cache files, not a heading\n+build/\n",
        untracked: false,
        tooLarge: false,
      }),
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    const reader = await screen.findByTestId("atlas-git-diff-pre");
    await waitFor(() => expect(reader).toHaveTextContent("cache files, not a heading"));
    // The file's own characters, not Markdown: the comment stays a line, and only the
    // document's name is a heading on this pane.
    expect(reader.querySelectorAll("h3, h4")).toHaveLength(0);
    expect(reader).toHaveTextContent("build/");
    // It is called a file, and a file at the folder's root does not read its name twice.
    const header = screen.getByTestId("atlas-git-change-groups");
    expect(header).toHaveTextContent("고친 파일");
    expect(header).not.toHaveTextContent("고친 문서");
  });
});

describe("AtlasGitPanel inline markdown", () => {
  it("renders bold and code without asterisks and backticks", async () => {
    installDesktopGit({
      documentDiff: () => ({
        path: "docs/elements/bar.md",
        diff: [
          "diff --git a/docs/elements/bar.md b/docs/elements/bar.md",
          "@@ -1,2 +1,3 @@",
          " A single location (`/agents/`) where you **receive and attach** tools.",
          "+One more line.",
          "",
        ].join("\n"),
        untracked: false,
        tooLarge: false,
      }),
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    const reader = await screen.findByTestId("atlas-git-diff-pre");
    await waitFor(() => expect(reader).toHaveTextContent("receive and attach"));
    expect(reader.textContent).not.toContain("**");
    expect(reader.textContent).not.toContain("`");
    expect(reader.querySelector("code")).toHaveTextContent("/agents/");
    expect(reader.querySelector("b")).toHaveTextContent("receive and attach");
  });

  it("renders numbered lists as items with the document's numbers", async () => {
    installDesktopGit({
      documentDiff: () => ({
        path: "docs/elements/bar.md",
        diff: [
          "diff --git a/docs/elements/bar.md b/docs/elements/bar.md",
          "@@ -1,3 +1,3 @@",
          " 1. **Executor List**: tools confirmed on this device.",
          " 2. **Connection Check**: review eight steps.",
          "",
        ].join("\n"),
        untracked: false,
        tooLarge: false,
      }),
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    const reader = await screen.findByTestId("atlas-git-diff-pre");
    await waitFor(() => expect(reader).toHaveTextContent("Executor List"));
    expect(reader.textContent).not.toContain("**");
    expect(reader.textContent).toContain("2.");
  });
});

describe("AtlasGitPanel explains a missing control", () => {
  // A step that deleted the document says so instead of silently omitting the restore door.
  const GRAPH = {
    nodes: [
      {
        id: "capability:foo",
        title: "Foo Capability",
        display: "첫 실행 안내",
        kind: "capability",
        projectIds: [],
        evidenceIds: ["capabilities/foo"],
        hasOwnDocument: true,
        agentSlug: "capabilities/foo",
        ref: null,
        lastApprovedAt: "",
        lastApprovedBy: "",
        summary: null,
      },
    ],
    edges: [],
  } as unknown as NonNullable<Parameters<typeof AtlasGitPanel>[0]["graph"]>;

  it("says the step deleted the document instead of offering restore", async () => {
    installDesktopGit({
      history: [
        {
          shortHash: "del1234",
          hash: "del1234def5678",
          subject: "chore: retire the foo capability",
          relativeTime: "2 hours ago",
          isoTime: "2026-09-19T06:00:00.000Z",
          files: [
            { path: "docs/capabilities/foo.md", status: "deleted", kind: "capability", slug: "capabilities/foo", renamedFrom: null },
          ],
        },
      ],
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" graph={GRAPH} />);
    fireEvent.click(await screen.findByTestId("atlas-git-history-item"));
    await screen.findByTestId("atlas-git-history-detail");
    expect(await screen.findByTestId("atlas-git-restore-absent")).toHaveTextContent("지웠어요");
    expect(screen.queryByTestId("atlas-git-restore")).toBeNull();
  });
});

describe("AtlasGitPanel — confirms that swap in take and return focus", () => {
  it("Push with uncommitted changes opens the commit confirm instead of committing silently", async () => {
    // `git_snapshot(push:true)` records pending changes first, so Push must confirm them.
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    const push = await screen.findByTestId("atlas-git-remote-push");
    // The hint is the shared tooltip, not a native `title`: it opens on keyboard focus.
    expect(push.getAttribute("title")).toBeNull();
    act(() => push.focus());
    const hints = await screen.findAllByTestId("atlas-git-remote-push-hint");
    expect(hints[0]).toHaveTextContent("커밋");
    expect(hints[0]).toHaveTextContent("git push");
    fireEvent.click(push);
    const step = await screen.findByTestId("atlas-git-confirm-step");
    expect(
      tauriApiMock.invoke.mock.calls.filter(([command]) => command === "git_snapshot"),
    ).toHaveLength(0);
    expect(screen.getByTestId("atlas-git-push-optin")).toBeChecked();
    expect(document.activeElement).toBe(screen.getByTestId("atlas-git-message-input"));
    fireEvent.keyDown(step, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("atlas-git-confirm-step")).toBeNull());
    expect(document.activeElement).toBe(screen.getByTestId("atlas-git-remote-push"));
    // The send tick belonged to that one confirm: the next plain commit is not commit-and-push.
    fireEvent.click(screen.getByTestId("atlas-git-snapshot-button"));
    await screen.findByTestId("atlas-git-confirm-step");
    expect(screen.getByTestId("atlas-git-push-optin")).not.toBeChecked();
  });

  it("the commit step focuses its message, Escape cancels, and focus returns to the commit button", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-snapshot-button"));
    const input = await screen.findByTestId("atlas-git-message-input");
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("atlas-git-confirm-step")).toBeNull());
    expect(document.activeElement).toBe(screen.getByTestId("atlas-git-snapshot-button"));
  });

  it("the discard step lands on its safe answer, Escape cancels, focus returns to the door", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-change-groups");
    const rows = screen.getAllByTestId("atlas-git-change-row");
    fireEvent.click(rows.find((row) => row.textContent?.includes("bar"))!);
    fireEvent.click(await screen.findByTestId("atlas-git-discard"));
    const step = await screen.findByTestId("atlas-git-discard-step");
    expect(document.activeElement).toBe(screen.getByTestId("atlas-git-discard-cancel"));
    fireEvent.keyDown(step, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("atlas-git-discard-step")).toBeNull());
    expect(document.activeElement).toBe(screen.getByTestId("atlas-git-discard"));

    // Cancel by press returns focus the same way.
    fireEvent.click(screen.getByTestId("atlas-git-discard"));
    fireEvent.click(await screen.findByTestId("atlas-git-discard-cancel"));
    await waitFor(() => expect(screen.queryByTestId("atlas-git-discard-step")).toBeNull());
    expect(document.activeElement).toBe(screen.getByTestId("atlas-git-discard"));
  });
});

describe("AtlasGitPanel — a jump along one document's history keeps that document", () => {
  /*
   * A jump from a document's history must open on that document, or the restore door would
   * restore the step's first document instead.
   */
  const node = (id: string, kind: string, slug: string, display: string) => ({
    id,
    title: display,
    display,
    kind,
    projectIds: [],
    evidenceIds: [slug],
    hasOwnDocument: true,
    agentSlug: slug,
    ref: null,
    lastApprovedAt: "",
    lastApprovedBy: "",
    summary: null,
  });
  const GRAPH = {
    nodes: [
      node("vault-readme:README", "vault-readme", "README", "볼트 안내"),
      node("capability:foo", "capability", "capabilities/foo", "푸 기능"),
      node("element:bar", "element", "elements/bar", "바 요소"),
    ],
    edges: [],
  } as unknown as NonNullable<Parameters<typeof AtlasGitPanel>[0]["graph"]>;

  const entry = (path: string, status: string, kind: string | null, slug: string) => ({
    path,
    status,
    kind,
    slug,
    renamedFrom: null,
    readAt: 1_790_000_000_003,
  });
  const README = entry("docs/README.md", "added", "vault-readme", "README");
  const FOO = entry("docs/capabilities/foo.md", "modified", "capability", "capabilities/foo");
  const BAR = entry("docs/elements/bar.md", "modified", "element", "elements/bar");
  const commit = (n: number, subject: string, files: unknown[]) => ({
    shortHash: `f${n}00000`,
    hash: `f${n}${"0".repeat(38)}`,
    subject,
    relativeTime: `${n} days ago`,
    isoTime: new Date(Date.parse("2026-09-25T08:00:00Z") - n * 86_400_000).toISOString(),
    files,
  });
  // Newest first: a step that sharpened two documents, then the import that added every document.
  const NEWER = commit(1, "docs: sharpen the bar element", [FOO, BAR]);
  const IMPORT = commit(3, "docs: import the vault", [
    README,
    { ...FOO, status: "added" },
    { ...BAR, status: "added" },
  ]);
  const CLEAN = { ...STATUS_WITH_CHANGES, changedCount: 0, ahead: 0, behind: 0 };
  const NO_DIFF = { count: 0, files: [], diff: "" };
  const restoreCalls = () =>
    tauriApiMock.invoke.mock.calls.filter(([command]) => command === "git_restore_file");
  const chips = () => screen.getAllByTestId("atlas-git-concept-chip");
  const chip = (label: string) => chips().find((c) => c.textContent === label)!;
  const selectedRow = () =>
    screen.getAllByTestId("atlas-git-history-item").find((row) => row.getAttribute("aria-expanded") === "true");

  /** A history whose path-scoped reads answer with the steps that touched that path, as git does. */
  function installHistory(steps: Array<ReturnType<typeof commit>>) {
    installDesktopGit({
      status: CLEAN,
      diff: NO_DIFF,
      history: (limit: number, path?: string) =>
        (path ? steps.filter((step) => step.files.some((file) => (file as { path: string }).path === path)) : steps).slice(0, limit),
    });
  }

  /** jsdom has no `scrollIntoView`; record what was brought into view. */
  function recordReveals() {
    const reveal = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, writable: true, value: reveal });
    return reveal;
  }
  afterEach(() => {
    delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it("concepts lens: the older step opens with the same concept pressed, in view, and restore puts back that document", async () => {
    const reveal = recordReveals();
    installHistory([NEWER, IMPORT]);
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" graph={GRAPH} />);
    await screen.findByTestId("atlas-git-history-detail");
    fireEvent.click(chip("바 요소"));
    const steps = await screen.findAllByTestId("atlas-git-document-step");
    expect(steps).toHaveLength(1);
    reveal.mockClear();

    fireEvent.click(steps[0]);
    await waitFor(() => expect(selectedRow()).toHaveTextContent("Import the vault"));
    // The vault guide is a file of the step, never a concept chip (`isCanonicalConcept`), so the
    // import's chips are its two concepts, the capability first; the jump must not fall back to it.
    await waitFor(() => expect(chips()).toHaveLength(2));
    expect(chips()[0]).toHaveTextContent("푸 기능");
    expect(chip("바 요소")).toHaveAttribute("aria-checked", "true");
    expect(chips().filter((c) => c.getAttribute("aria-checked") === "true")).toHaveLength(1);
    expect(reveal.mock.contexts, "the followed chip was not brought into view").toContain(chip("바 요소"));

    // The door names the file it puts back before it is pressed, and the confirm names its path.
    const door = await screen.findByTestId("atlas-git-restore");
    expect(door).toHaveTextContent(/^이 시점으로 되돌리기$/);
    expect(door).toHaveAccessibleName(/bar\.md/);
    expect(door).not.toHaveAccessibleName(/README/);
    fireEvent.click(door);
    expect(await screen.findByTestId("atlas-git-restore-step")).toHaveTextContent("docs/elements/bar.md");
    fireEvent.click(screen.getByTestId("atlas-git-restore-confirm"));
    await waitFor(() => expect(restoreCalls()).toHaveLength(1));
    expect(restoreCalls()[0][1]).toEqual({
      vaultPath: "/repo/vault",
      relativePath: "docs/elements/bar.md",
      source: IMPORT.hash,
      // The page lists no uncommitted change of this document.
      over: "unchanged",
    });
  });

  it("files lens: the older step opens in the files lens on the same file, in view, and restore puts back that file", async () => {
    const reveal = recordReveals();
    installHistory([NEWER, IMPORT]);
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" graph={GRAPH} />);
    await screen.findByTestId("atlas-git-history-detail");
    fireEvent.click(screen.getByTestId("atlas-git-lens-files"));
    fireEvent.click(
      (await screen.findAllByTestId("atlas-git-commit-file")).find((row) => row.textContent?.includes("bar.md"))!,
    );
    await waitFor(() => expect(screen.getByTestId("atlas-git-commit-diff")).toHaveTextContent("바 요소"));
    reveal.mockClear();

    fireEvent.click((await screen.findAllByTestId("atlas-git-document-step"))[0]);
    await waitFor(() => expect(selectedRow()).toHaveTextContent("Import the vault"));
    expect(screen.getByTestId("atlas-git-lens-files")).toHaveAttribute("aria-selected", "true");
    const current = screen
      .getAllByTestId("atlas-git-commit-file")
      .filter((row) => row.getAttribute("aria-current") === "true");
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveTextContent("docs/elements/bar.md");
    expect(reveal.mock.contexts, "the followed file row was not brought into view").toContain(current[0]);
    expect(screen.getByTestId("atlas-git-commit-diff")).toHaveTextContent("바 요소");

    const door = await screen.findByTestId("atlas-git-restore");
    expect(door).toHaveAccessibleName(/bar\.md/);
    fireEvent.click(door);
    fireEvent.click(await screen.findByTestId("atlas-git-restore-confirm"));
    await waitFor(() => expect(restoreCalls()).toHaveLength(1));
    expect(restoreCalls()[0][1]).toMatchObject({ relativePath: "docs/elements/bar.md", source: IMPORT.hash });
  });

  it("a step whose files do not hold the followed document says so, selects no other document, and offers no door", async () => {
    // A merge git lists in a document's own history carries no file list of its own; whatever
    // the step holds, another document must never stand in for the one being followed.
    const MERGE = commit(2, "Merge branch 'drafts'", [FOO]);
    installDesktopGit({
      status: CLEAN,
      diff: NO_DIFF,
      history: (limit: number, path?: string) =>
        (path === BAR.path ? [NEWER, MERGE] : [NEWER, MERGE, IMPORT]).slice(0, limit),
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" graph={GRAPH} />);
    await screen.findByTestId("atlas-git-history-detail");
    fireEvent.click(chip("바 요소"));
    fireEvent.click((await screen.findAllByTestId("atlas-git-document-step"))[0]);
    await waitFor(() => expect(selectedRow()).toHaveTextContent("Merge branch 'drafts'"));

    const notice = await screen.findByTestId("atlas-git-doc-not-in-step");
    expect(notice).toHaveTextContent("bar.md");
    expect(chips().filter((c) => c.getAttribute("aria-checked") === "true")).toHaveLength(0);
    expect(screen.queryByTestId("atlas-git-restore")).toBeNull();
    // The followed document's own steps stay one press away: the newer step that did change it.
    await screen.findByTestId("atlas-git-document-history");
    const own = screen.getAllByTestId("atlas-git-document-step");
    expect(own).toHaveLength(1);
    expect(own[0].querySelector("[title]")).toHaveAttribute("title", NEWER.subject);

    // Choosing another document is the person's own press, and only then does its door open.
    fireEvent.click(chip("푸 기능"));
    expect(screen.queryByTestId("atlas-git-doc-not-in-step")).toBeNull();
    expect(await screen.findByTestId("atlas-git-restore")).toHaveAccessibleName(/foo\.md/);
  });

  it("a jump to the step that deleted the followed document opens it where the missing door is explained", async () => {
    const DELETED = commit(2, "chore: retire the bar element", [{ ...BAR, status: "deleted", kind: null }]);
    installHistory([NEWER, DELETED, IMPORT]);
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" graph={GRAPH} />);
    await screen.findByTestId("atlas-git-history-detail");
    fireEvent.click(chip("바 요소"));
    // The document's own steps, newest first, without the one on screen: [retire, import].
    const steps = await screen.findAllByTestId("atlas-git-document-step");
    expect(steps).toHaveLength(2);
    fireEvent.click(steps[0]);
    await waitFor(() => expect(selectedRow()).toHaveTextContent("Retire the bar element"));

    expect(screen.getByTestId("atlas-git-lens-files")).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getAllByTestId("atlas-git-commit-file").find((row) => row.getAttribute("aria-current") === "true"),
    ).toHaveTextContent("docs/elements/bar.md");
    expect(await screen.findByTestId("atlas-git-restore-absent")).toBeInTheDocument();
    expect(screen.queryByTestId("atlas-git-restore")).toBeNull();
  });

  it("a plain press on a step in the list is not a jump: it ends the follow and opens that step as usual", async () => {
    const MERGE = commit(2, "Merge branch 'drafts'", [FOO]);
    installDesktopGit({
      status: CLEAN,
      diff: NO_DIFF,
      history: (limit: number, path?: string) =>
        (path === BAR.path ? [NEWER, MERGE] : [NEWER, MERGE, IMPORT]).slice(0, limit),
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" graph={GRAPH} />);
    await screen.findByTestId("atlas-git-history-detail");
    fireEvent.click(chip("바 요소"));
    fireEvent.click((await screen.findAllByTestId("atlas-git-document-step"))[0]);
    await screen.findByTestId("atlas-git-doc-not-in-step");

    fireEvent.click(screen.getAllByTestId("atlas-git-history-item").find((row) => row.textContent?.includes("Import the vault"))!);
    await waitFor(() => expect(selectedRow()).toHaveTextContent("Import the vault"));
    expect(screen.queryByTestId("atlas-git-doc-not-in-step")).toBeNull();
    // The concept being read is still the pressed one where the step changed it.
    await waitFor(() => expect(chip("바 요소")).toHaveAttribute("aria-checked", "true"));
  });
});

/*
 * Each remote state says its own fact; offering to connect where `origin` exists or HEAD is
 * detached would overwrite the real remote with `git remote set-url origin`.
 */
describe("AtlasGitPanel — the remote state is told as it is", () => {
  const CLEAN = { count: 0, files: [], diff: "" };
  const NEVER_SENT = {
    ...STATUS_WITH_CHANGES,
    branch: "feature-x",
    upstream: null,
    ahead: null,
    behind: null,
    changedCount: 0,
    hasOrigin: true,
    detached: false,
    headShortHash: "1a2b3c4",
  };

  const setRemoteCalls = () =>
    tauriApiMock.invoke.mock.calls.filter(([command]) => command === "git_set_remote");

  it("origin exists and the branch was never sent: it says so, and its one press sends and sets the upstream", async () => {
    installDesktopGit({
      status: NEVER_SENT,
      diff: CLEAN,
      snapshot: {
        committed: false,
        reason: "no-changes",
        push: { pushed: true, remoteUrl: "git@github.com:me/repo.git", message: null, guidance: null },
      },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    const plate = await screen.findByTestId("atlas-git-remote-state");
    expect(screen.getByTestId("atlas-git-location-ref")).toHaveTextContent("feature-x");
    expect(plate).toHaveTextContent("origin에 아직 푸시하지 않은 브랜치예요");
    expect(plate).not.toHaveTextContent("원격 저장소가 아직 없어요");
    // Nothing on this screen can reach the form that rewrites `origin`.
    expect(screen.queryByTestId("atlas-git-remote-toggle")).toBeNull();

    const push = screen.getByTestId("atlas-git-remote-push");
    act(() => push.focus());
    const [hint] = await screen.findAllByTestId("atlas-git-remote-push-hint");
    expect(hint).toHaveTextContent("feature-x 브랜치를 origin에 처음 푸시해요");
    expect(hint).toHaveTextContent("git push -u origin feature-x");

    fireEvent.click(push);
    await waitFor(() => expect(tauriApiMock.invoke).toHaveBeenCalledWith("git_push_only", {
      vaultPath: "/repo/vault", expectedBranch: "feature-x", expectedHead: "1a2b3c4d5e6f7890",
      expectedUpstream: null, setUpstream: true,
    }));
    expect(snapshotInvokeCalls()).toHaveLength(0);
    expect(await screen.findByTestId("atlas-git-remote-notice")).toHaveTextContent(
      "feature-x 브랜치를 origin에 푸시했어요",
    );
    expect(setRemoteCalls()).toHaveLength(0);
  });

  it("with changes pending, the first send opens the commit confirm, ticked, and names what the tick does", async () => {
    installDesktopGit({ status: { ...NEVER_SENT, changedCount: 2 } });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    fireEvent.click(await screen.findByTestId("atlas-git-remote-push"));
    await screen.findByTestId("atlas-git-confirm-step");
    expect(snapshotInvokeCalls()).toHaveLength(0);
    const tick = screen.getByTestId("atlas-git-push-optin");
    expect(tick).toBeChecked();
    expect(tick).toBeEnabled();
    expect(screen.getByTestId("atlas-git-confirm-step")).toHaveTextContent(
      "feature-x 브랜치를 처음 푸시하고",
    );

    fireEvent.click(screen.getByTestId("atlas-git-confirm-button"));
    await waitFor(() => expect(snapshotInvokeCalls()).toHaveLength(1));
    expect(snapshotInvokeCalls()[0][1]).toMatchObject({ push: true, setUpstream: true });
  });

  it("refreshes a changed branch after refusing the stale push", async () => {
    let changed = false;
    installDesktopGit({
      status: () => changed ? { ...NEVER_SENT, branch: "other" } : NEVER_SENT,
      diff: CLEAN,
      pushOnly: () => { changed = true; throw "push-state-changed"; },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-remote-push"));
    expect(await screen.findByTestId("atlas-git-remote-error")).toHaveTextContent("보내지 않았어요");
    await waitFor(() => expect(screen.getByTestId("atlas-git-location-ref")).toHaveTextContent("other"));
    expect(snapshotInvokeCalls()).toHaveLength(0);
  });

  it("says a first send succeeded even when tracking setup failed", async () => {
    installDesktopGit({
      status: NEVER_SENT,
      diff: CLEAN,
      pushOnly: { pushed: true, upstreamSet: false, message: "push-tracking-not-set", guidance: null },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-remote-push"));
    expect(await screen.findByTestId("atlas-git-remote-error")).toHaveTextContent("커밋은 보냈지만");
    expect(screen.queryByTestId("atlas-git-remote-notice")).toBeNull();
  });

  it("keeps the send outcome visible when the following status read fails", async () => {
    let sent = false;
    installDesktopGit({
      status: () => { if (sent) throw "git-command-failed"; return NEVER_SENT; },
      diff: CLEAN,
      pushOnly: () => { sent = true; return { pushed: true, upstreamSet: false, message: "push-tracking-not-set", guidance: null }; },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-remote-push"));
    const loadError = await screen.findByTestId("atlas-git-load-error");
    expect(loadError).toHaveTextContent("커밋은 보냈지만");
    expect(within(loadError).getByTestId("atlas-git-retry")).toBeInTheDocument();
  });

  it("a detached HEAD names the commit, says sending needs a branch, and offers no send and no remote form", async () => {
    installDesktopGit({
      status: { ...NEVER_SENT, branch: "HEAD", detached: true, headShortHash: "f3e793f" },
      diff: CLEAN,
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    const plate = await screen.findByTestId("atlas-git-remote-state");
    expect(screen.getByTestId("atlas-git-location-ref")).toHaveTextContent("f3e793f");
    expect(screen.getByTestId("atlas-git-location-ref")).not.toHaveTextContent("HEAD");
    expect(plate).toHaveAttribute("data-remote-state", "detached");
    expect(plate).toHaveTextContent("푸시하려면 브랜치가 필요해요");
    expect(plate).not.toHaveTextContent("원격 저장소가 아직 없어요");
    // Said once: the plate states it, the lane names the missing branch; the full sentence with
    // the way out is the lane fact's hint, never a second line on screen.
    expect(screen.getByTestId("git-track-push-fact")).toHaveTextContent("푸시할 브랜치 없음");
    expect(screen.queryAllByText(/Push할 브랜치가 없어요/)).toHaveLength(0);
    for (const id of ["atlas-git-remote-push", "atlas-git-remote-toggle"]) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
    expect(setRemoteCalls()).toHaveLength(0);
  });

  it("a bridge that does not report origin is unknown: it claims no remote and offers nothing", async () => {
    // An older bridge answers without `hasOrigin`; absence is not "no remote".
    installDesktopGit({
      status: { ...STATUS_WITH_CHANGES, upstream: null, ahead: null, behind: null },
      diff: CLEAN,
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    const plate = await screen.findByTestId("atlas-git-remote-state");
    expect(plate).toHaveTextContent("이 브랜치는 푸시할 곳이 정해지지 않았어요");
    expect(plate).not.toHaveTextContent("원격 저장소가 아직 없어요");
    expect(screen.queryByTestId("atlas-git-remote-toggle")).toBeNull();
    expect(screen.queryByTestId("atlas-git-remote-push")).toBeNull();
  });

  it("no origin at all keeps the connect flow on the remote plate", async () => {
    installDesktopGit({
      status: { ...NEVER_SENT, hasOrigin: false },
      diff: CLEAN,
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);

    expect(await screen.findByTestId("atlas-git-remote-state")).toHaveAttribute("data-remote-state", "no-remote");
    expect(screen.getByTestId("atlas-git-remote-toggle")).toBeInTheDocument();
    expect(screen.queryByTestId("atlas-git-remote-push")).toBeNull();

    // Connected, the branch is "never sent": the form closes and the result speaks under the
    // header, where the first send now waits.
    fireEvent.click(screen.getByTestId("atlas-git-remote-toggle"));
    fireEvent.change(screen.getByTestId("atlas-git-remote-input"), {
      target: { value: "git@github.com:me/repo.git" },
    });
    fireEvent.click(screen.getByTestId("atlas-git-remote-submit"));
    expect(await screen.findByTestId("atlas-git-remote-notice")).toHaveTextContent(
      "원격 저장소를 연결했어요",
    );
    expect(screen.queryByTestId("atlas-git-remote-setup")).toBeNull();
    expect(setRemoteCalls()).toHaveLength(1);
  });
});

describe("AtlasGitPanel — a step names only concepts", () => {
  // The vault README (`vault-readme`) has a graph node but must never count as a concept.
  const node = (id: string, kind: string, display: string, slug: string) => ({
    id,
    title: display,
    display,
    kind,
    projectIds: [],
    evidenceIds: [slug],
    hasOwnDocument: true,
    agentSlug: slug,
    ref: null,
    lastApprovedAt: "",
    lastApprovedBy: "",
    summary: null,
  });
  const GRAPH = {
    nodes: [
      node("vault-readme:README", "vault-readme", "아틀라스 자기 볼트", "README"),
      node("capability:foo", "capability", "첫 실행 안내", "capabilities/foo"),
    ],
    edges: [],
  } as unknown as NonNullable<Parameters<typeof AtlasGitPanel>[0]["graph"]>;
  const FOUNDING = [
    {
      shortHash: "f000001",
      hash: "f000001aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      subject: "docs: map the product",
      relativeTime: "5 days ago",
      isoTime: "2026-09-20T10:00:00+09:00",
      files: [
        { path: "README.md", status: "added", kind: "vault-readme", slug: "README", renamedFrom: null },
        { path: "docs/capabilities/foo.md", status: "added", kind: "capability", slug: "capabilities/foo", renamedFrom: null },
      ],
    },
  ];

  it("counts and draws the step's concepts without the vault README", async () => {
    installDesktopGit({ diff: { count: 0, files: [], diff: "" }, history: FOUNDING });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" graph={GRAPH} />);
    const row = await screen.findByTestId("atlas-git-history-item");
    expect(row).toHaveTextContent("첫 실행 안내");
    expect(row).not.toHaveTextContent("아틀라스 자기 볼트");

    fireEvent.click(row);
    await screen.findByTestId("atlas-git-history-detail");
    expect(screen.getByTestId("atlas-git-lens-concepts")).toHaveTextContent(/바뀐 개념\s*1$/);
    // The files lens still lists every file the step touched, README among them.
    expect(screen.getByTestId("atlas-git-lens-files")).toHaveTextContent(/바뀐 파일\s*2$/);
    const chips = screen.getAllByTestId("atlas-git-concept-chip");
    expect(chips.map((chip) => chip.textContent)).toEqual(["첫 실행 안내"]);
    // The chip's glyph is its own kind's.
    expect(chips[0].querySelector("[data-kind-glyph]")?.getAttribute("data-kind-glyph")).toBe("capability");
  });
});

describe("AtlasGitPanel — the concepts lens reads what changed", () => {
  // The default concepts lens also reads the change itself, not only the card and history.
  const GRAPH = {
    nodes: [
      {
        id: "capability:foo",
        title: "Foo",
        display: "첫 실행 안내",
        kind: "capability",
        projectIds: [],
        evidenceIds: ["capabilities/foo"],
        hasOwnDocument: true,
        agentSlug: "capabilities/foo",
        ref: null,
        lastApprovedAt: "",
        lastApprovedBy: "",
        summary: "첫 실행에서 볼트를 만들어 준다",
      },
    ],
    edges: [],
  } as unknown as NonNullable<Parameters<typeof AtlasGitPanel>[0]["graph"]>;
  const STEP = [
    {
      shortHash: "abc1234",
      hash: "abc1234def5678",
      subject: "fix: 무언가 고쳤다",
      relativeTime: "2 hours ago",
      isoTime: "2026-07-23T10:00:00+09:00",
      files: [
        { path: "docs/capabilities/foo.md", status: "modified", kind: "capability", slug: "capabilities/foo", renamedFrom: null },
      ],
    },
  ];

  it("draws the focused concept's document with its changed line right under the chips, before its other steps and facts", async () => {
    installDesktopGit({ diff: { count: 0, files: [], diff: "" }, history: STEP });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" graph={GRAPH} />);
    fireEvent.click(await screen.findByTestId("atlas-git-history-item"));
    await screen.findByTestId("atlas-git-history-detail");
    expect(screen.getByTestId("atlas-git-lens-concepts")).toHaveAttribute("aria-selected", "true");

    const reader = await screen.findByTestId("atlas-git-concept-diff");
    await waitFor(() => expect(reader).toHaveTextContent("한 줄 새로 씀"));
    // Read at this step, in the same reader the files lens uses.
    expect(within(reader).getByTestId("atlas-git-diff-pre")).toHaveAttribute("aria-label", "첫 실행 안내");
    // The chip right above names the concept; the reader draws the document with no heading.
    expect(within(reader).queryByRole("heading", { name: "첫 실행 안내" })).toBeNull();
    expect(within(reader).queryByRole("heading", { name: "바뀐 내용" })).toBeNull();

    // The change, then the document's other steps, then the concept's facts.
    const facts = screen.getByTestId("atlas-git-concept-facts");
    const history = await screen.findByTestId("atlas-git-document-history");
    const shownReader = screen.getByTestId("atlas-git-concept-diff");
    // jsdom loads no stylesheet, so the screen is wide: the document's other steps and the facts
    // stand in the context column beside the reader, in that order.
    const context = screen.getByTestId("atlas-git-context");
    expect(context.contains(facts) && context.contains(history)).toBe(true);
    expect(context.contains(shownReader)).toBe(false);
    expect(history.compareDocumentPosition(facts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The restore door for the document being read sits on the concept row, above the reader,
    // beside what happened to the document.
    expect(screen.getByTestId("atlas-git-restore")).toBeInTheDocument();
    expect(screen.getByTestId("atlas-git-concept-change")).toHaveTextContent("고친 문서");
    // It asked for that document as that step left it.
    await waitFor(() =>
      expect(
        tauriApiMock.invoke.mock.calls.some(([command, args]) => {
          const input = (args ?? {}) as { relativePath?: string; source?: string };
          return (
            command === "git_document_diff" &&
            input.relativePath === "docs/capabilities/foo.md" &&
            input.source === "abc1234def5678"
          );
        }),
      ).toBe(true),
    );
  });
});

describe("AtlasGitPanel — a saved remote is not a dead end", () => {
  /*
   * A saved address without an upstream is the never-sent state (`describeRemoteState`), whose
   * one press is the first send.
   */
  const SAVED_NOT_SENT = { ...STATUS_WITH_CHANGES, upstream: null, ahead: null, behind: null, hasOrigin: true };
  const NO_REMOTE = { ...STATUS_WITH_CHANGES, upstream: null, ahead: null, behind: null, hasOrigin: false };
  const PUBLISHED = {
    committed: false,
    reason: "no-changes",
    commitHash: null,
    subject: null,
    summary: null,
    counts: { added: 0, modified: 0, deleted: 0, renamed: 0, total: 0 },
    files: [],
    stagedOutsideVault: [],
    push: { pushed: true, remoteUrl: "git@github.com:me/repo.git", message: null, guidance: null },
  };

  it("says the branch was never sent and offers the first send, which sets the upstream", async () => {
    installDesktopGit({ status: SAVED_NOT_SENT, diff: { count: 0, files: [], diff: "" }, snapshot: PUBLISHED });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    const plate = await screen.findByTestId("atlas-git-remote-state");
    expect(plate).not.toHaveTextContent("원격 저장소가 아직 없어요");
    expect(plate).toHaveAttribute("data-remote-state", "never-sent");
    // No door to the address form: with an origin saved it would rewrite that origin.
    expect(screen.queryByTestId("atlas-git-remote-toggle")).toBeNull();

    const firstSend = screen.getByTestId("atlas-git-remote-push");
    // Once sent, git reports the upstream, and the first send gives way to Fetch, Pull and Push.
    const answer = tauriApiMock.invoke.getMockImplementation()!;
    tauriApiMock.invoke.mockImplementation(async (command: string, args?: Record<string, unknown>) =>
      command === "git_status" && tauriApiMock.invoke.mock.calls.some(([c]) => c === "git_push_only") ? STATUS_WITH_CHANGES : answer(command, args),
    );
    act(() => firstSend.focus());
    fireEvent.click(firstSend);
    await waitFor(() => {
      const calls = tauriApiMock.invoke.mock.calls.filter(([c]) => c === "git_push_only");
      expect(calls).toHaveLength(1);
      expect(calls[0][1]).toMatchObject({ expectedBranch: "main", setUpstream: true });
    });
    const notice = await screen.findByTestId("atlas-git-remote-notice");
    expect(notice).toHaveTextContent("main 브랜치를 origin에 푸시했어요");
    // Said with the screen it describes: the three remote actions are already there.
    await waitFor(() => expect(screen.queryByTestId("atlas-git-remote-state")).toBeNull());
    expect(screen.getByTestId("atlas-git-remote-fetch")).toBeInTheDocument();
    expect(screen.getByTestId("atlas-git-remote-pull")).toBeInTheDocument();
    // Push keeps its place on the track, so focus stays on it; it never jumps to Pull, where a
    // second Enter would pull.
    expect(document.activeElement).not.toBe(screen.getByTestId("atlas-git-remote-pull"));
  });

  it("with changes pending, the first send opens the save step with the send ticked and enabled", async () => {
    installDesktopGit({ status: SAVED_NOT_SENT });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-remote-push"));
    await screen.findByTestId("atlas-git-confirm-step");
    expect(snapshotInvokeCalls()).toHaveLength(0);
    const optIn = screen.getByTestId("atlas-git-push-optin");
    expect(optIn).toBeEnabled();
    expect(optIn).toBeChecked();
    expect(screen.getByTestId("atlas-git-confirm-step")).toHaveTextContent("main 브랜치를 처음 푸시하고");
    fireEvent.click(screen.getByTestId("atlas-git-confirm-button"));
    await waitFor(() => {
      const calls = snapshotInvokeCalls();
      expect(calls).toHaveLength(1);
      expect(calls[0][1]).toMatchObject({ push: true, setUpstream: true });
    });
  });

  it("a plain save never asks for the upstream", async () => {
    installDesktopGit({ status: SAVED_NOT_SENT });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-snapshot-button"));
    fireEvent.click(await screen.findByTestId("atlas-git-confirm-button"));
    await waitFor(() => expect(snapshotInvokeCalls()).toHaveLength(1));
    // The bridge always names the flag, so "never asks" reads as `false`.
    expect(snapshotInvokeCalls()[0][1]).toMatchObject({ push: false, setUpstream: false });
  });

  it("the connect press ends when its answer lands, and the location says so while the screen re-reads", async () => {
    installDesktopGit({ status: NO_REMOTE, diff: { count: 0, files: [], diff: "" } });
    const answer = tauriApiMock.invoke.getMockImplementation()!;
    let holdReads = false;
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    tauriApiMock.invoke.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
      if (holdReads && command === "git_status") {
        await held;
        return SAVED_NOT_SENT;
      }
      return answer(command, args);
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-remote-toggle"));
    fireEvent.change(screen.getByTestId("atlas-git-remote-input"), {
      target: { value: "git@github.com:me/repo.git" },
    });
    holdReads = true;
    fireEvent.click(screen.getByTestId("atlas-git-remote-submit"));

    // The notice is on screen while the status read is still held.
    expect(await screen.findByTestId("atlas-git-remote-notice")).toHaveTextContent("원격 저장소를 연결했어요");
    // The press is over: the form closed with git's answer instead of reading "Connecting…".
    expect(screen.queryByTestId("atlas-git-remote-submit")).toBeNull();
    const plate = screen.getByTestId("atlas-git-remote-state");
    expect(plate).not.toHaveTextContent("원격 저장소가 아직 없어요");
    expect(plate).toHaveAttribute("data-remote-state", "never-sent");
    expect(screen.getByTestId("atlas-git-remote-push")).toBeInTheDocument();

    await act(async () => {
      release();
      await held;
    });
    await waitFor(() =>
      expect(screen.getByTestId("atlas-git-remote-state")).toHaveAttribute("data-remote-state", "never-sent"),
    );
  });

  it("a save that was sent says so once, and a send that failed says git's reason", async () => {
    const saved = {
      committed: true,
      reason: null,
      commitHash: "abc",
      subject: "s",
      summary: "s",
      counts: { added: 1, modified: 1, deleted: 0, renamed: 0, total: 2 },
      files: [],
      stagedOutsideVault: [],
    };
    installDesktopGit({
      snapshot: { ...saved, push: { pushed: true, remoteUrl: "git@github.com:me/repo.git", message: null, guidance: null } },
    });
    const sent = renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-remote-push"));
    fireEvent.click(await screen.findByTestId("atlas-git-confirm-button"));
    const line = await screen.findByTestId("atlas-git-snapshot-result");
    // "Saved 2 · Saved 2 and sent to …" said the save twice.
    expect(line.textContent).toBe("2개 커밋하고 git@github.com:me/repo.git에 푸시했어요");
    sent.unmount();

    // Sent, but the branch could not be set to follow it: said, not dropped.
    tauriApiMock.invoke.mockReset();
    installDesktopGit({
      snapshot: { ...saved, push: { pushed: true, remoteUrl: "x", message: "push-tracking-not-set", guidance: null } },
    });
    const untracked = renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-remote-push"));
    fireEvent.click(await screen.findByTestId("atlas-git-confirm-button"));
    expect(await screen.findByTestId("atlas-git-snapshot-result")).toHaveTextContent("커밋은 보냈지만");
    untracked.unmount();

    tauriApiMock.invoke.mockReset();
    installDesktopGit({
      snapshot: {
        ...saved,
        push: { pushed: false, remoteUrl: null, message: "remote-unreachable: fatal: could not read from remote repository.", guidance: "git remote -v" },
      },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-remote-push"));
    fireEvent.click(await screen.findByTestId("atlas-git-confirm-button"));
    const failed = await screen.findByTestId("atlas-git-snapshot-result");
    expect(failed).toHaveTextContent("2개 커밋했어요 · 원격 저장소에 닿지 못했어요");
    // An empty remote name ("Couldn't reach .") is not a reason.
    expect(failed.textContent).not.toMatch(/\s에 닿지 못했어요/);
  });

  it("without a saved origin the line still says there is no remote, with the connect door", async () => {
    installDesktopGit({ status: NO_REMOTE });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    const plate = await screen.findByTestId("atlas-git-remote-state");
    expect(plate).toHaveTextContent("원격 저장소가 아직 없어요");
    expect(screen.queryByTestId("atlas-git-remote-push")).toBeNull();
    expect(screen.getByTestId("atlas-git-remote-toggle")).toHaveTextContent("원격 저장소 연결");
  });
});

describe("AtlasGitPanel — review fixes on the track", () => {
  const deferred = <T,>() => {
    let resolve: (value: T) => void = () => {};
    const promise = new Promise<T>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  };
  const PULLED = { ok: true, upstream: "origin/main", changedFiles: 1 };

  it("a pull that stops on a conflict says so, and the unfinished merge holds every press", async () => {
    let attempted = false;
    installDesktopGit({
      status: () => (attempted ? { ...STATUS_WITH_CHANGES, operation: "merge" } : STATUS_WITH_CHANGES),
      pull: () => {
        attempted = true;
        throw "pull-conflict: CONFLICT (content): Merge conflict in docs/elements/bar.md\ngit status";
      },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-remote-pull"));
    expect(await screen.findByTestId("atlas-git-remote-error")).toHaveTextContent("충돌");
    const operation = await screen.findByTestId("atlas-git-operation");
    expect(operation).toHaveTextContent("머지가 끝나지 않았어요");
    expect(operation).toHaveTextContent("git status");
    for (const id of ["atlas-git-snapshot-button", "atlas-git-remote-pull", "atlas-git-remote-push"]) {
      expect(screen.getByTestId(id)).toHaveAttribute("aria-disabled", "true");
    }
    // A held press does nothing.
    const pulls = () => tauriApiMock.invoke.mock.calls.filter(([command]) => command === "git_pull").length;
    fireEvent.click(screen.getByTestId("atlas-git-remote-pull"));
    fireEvent.click(screen.getByTestId("atlas-git-snapshot-button"));
    expect(pulls()).toBe(1);
    expect(screen.queryByTestId("atlas-git-confirm-step")).toBeNull();
  });

  it("the Pull scope does not promise that edited documents are kept", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-behind-row"));
    const scope = await screen.findByTestId("atlas-git-pull-scope");
    expect(scope).toHaveTextContent("커밋 안 함");
    expect(scope).not.toHaveTextContent("유지");
  });

  it("a saved origin never sent to claims no commits only here and draws them neutral", async () => {
    installDesktopGit({
      status: { ...STATUS_WITH_CHANGES, upstream: null, ahead: null, behind: null, hasOrigin: true, detached: false },
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    const station = await screen.findByTestId("git-track-station-unpushed");
    expect(station).not.toHaveTextContent("이 컴퓨터에만");
    // An unknown count draws no numeral and no mark: the state phrase is the station.
    expect(station).toHaveTextContent(/^푸시 여부 모름$/);
    expect(station.querySelector("[data-state-mark]")).toBeNull();
    const sections = screen.getAllByTestId("atlas-git-section").map((section) => section.getAttribute("data-section"));
    expect(sections).toContain("commits");
    expect(sections).not.toContain("unpushed");
    expect(sections).not.toContain("shared");
    const row = screen.getByTestId("atlas-git-history-item");
    expect(row).toHaveAttribute("data-stretch", "commits");
    // The mark lives on the section heading, never on the row.
    expect(row.querySelector("[data-state-mark]")).toBeNull();
    const heading = screen.getAllByTestId("atlas-git-section").find((section) => section.getAttribute("data-section") === "commits");
    expect(heading?.querySelector("[data-state-mark]")).toHaveAttribute("data-state-mark", "dot");
  });

  it("labels a merge that brought no concepts as brought in", async () => {
    installDesktopGit({
      status: { ...STATUS_WITH_CHANGES, ahead: 1, behind: 0 },
      history: [{ ...HISTORY[0], subject: "Merge branch 'side'", files: [], isMerge: true }],
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    expect(await screen.findByTestId("atlas-git-history-item")).toHaveTextContent("머지로 들여옴");
  });

  it("counts the files a merge brought onto its first-parent line", async () => {
    installDesktopGit({
      status: { ...STATUS_WITH_CHANGES, ahead: 1, behind: 0 },
      history: [{ ...HISTORY[0], subject: "Merge branch 'side'", isMerge: true }],
    });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-history-item"));
    await screen.findByTestId("atlas-git-history-detail");
    expect(screen.getByTestId("atlas-git-lens-files")).toHaveTextContent("1");
  });

  it("holds discard while a Pull runs: one write at a time", async () => {
    const pull = deferred<typeof PULLED>();
    installDesktopGit({ pull: () => pull.promise });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    await screen.findByTestId("atlas-git-change-groups");
    // Pull shows its scope; reading a document again while it runs must not reopen a write.
    fireEvent.click(screen.getByTestId("atlas-git-remote-pull"));
    fireEvent.click(screen.getAllByTestId("atlas-git-change-row").find((row) => row.textContent?.includes("bar"))!);
    fireEvent.click(await screen.findByTestId("atlas-git-discard"));
    expect(await screen.findByTestId("atlas-git-discard-confirm")).toBeDisabled();
    fireEvent.click(screen.getByTestId("atlas-git-discard-confirm"));
    expect(tauriApiMock.invoke.mock.calls.some(([command]) => command === "git_restore_file")).toBe(false);
    await act(async () => pull.resolve(PULLED));
    await waitFor(() => expect(screen.getByTestId("atlas-git-discard-confirm")).toBeEnabled());
  });

  it("draws the inbound mark while a Pull runs and removes it when the Pull answers", async () => {
    const pull = deferred<typeof PULLED>();
    installDesktopGit({ pull: () => pull.promise });
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-remote-pull"));
    const packet = await screen.findByTestId("git-track-packet");
    expect(packet).toHaveAttribute("data-direction", "inbound");
    await act(async () => pull.resolve(PULLED));
    await waitFor(() => expect(screen.queryByTestId("git-track-packet")).toBeNull());
  });

  it("Enter in the commit message never breaks the line, and never cuts an IME composition short", async () => {
    installDesktopGit();
    renderPanel(<AtlasGitPanel vaultPath="/repo/vault" />);
    fireEvent.click(await screen.findByTestId("atlas-git-snapshot-button"));
    const input = await screen.findByTestId("atlas-git-message-input");
    // fireEvent returns false when the handler called preventDefault.
    expect(fireEvent.keyDown(input, { key: "Enter", isComposing: false })).toBe(false);
    expect(fireEvent.keyDown(input, { key: "Enter", isComposing: true })).toBe(true);
    expect(snapshotInvokeCalls()).toHaveLength(0);
  });
});
