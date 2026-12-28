import { useCallback, useEffect, useEffectEvent, useId, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import { useFormatter, useTranslations } from "use-intl";

import { useTurnWait } from "@/shared/lib/git/repository/turn-wait";
import { cn } from "@/shared/lib/cn";
import { gitOpenInEditor, type GitChangedRow } from "@/shared/lib/git/repository/changes";
import type { GitStatusResult } from "@/shared/lib/git/tauri-git";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { FOLDED_AWAY, useFoldedList } from "@/shared/lib/navigation/use-folded-list";
import { useKeptScroll } from "@/shared/lib/navigation/use-kept-scroll";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { useRevealFailure } from "@/shared/lib/failures/reveal-failure";
import { useToast } from "@/shared/ui";
import { PageListButton } from "@/shared/ui/layout/page-list-button";

import { documentNameOf, fromTheTop } from "../lib/document-name";
import { rowOfDocument } from "../lib/document-row";
import { isNarrowed, narrow, NOT_NARROWED, type Narrowing } from "../lib/narrowing";
import { begin, isLate, isTicked, keepListed, leftOutOf, setTick, tickOnly, toggleAll, type Ticks } from "../model/ticks";
import { commitStanding } from "../model/commit-standing";
import { commit, pushCommitted, stopCommit, type PushWay } from "../model/commit-press";
import { isStale } from "../model/file-lines";
import { fileActs } from "../model/file-acts";
import { endAsked, mergeActs } from "../model/merge-acts";
import { changeNextCommit, landRun, nextCommitOf, saidAfterAnEdit, useNextCommit, type NextCommit } from "../model/next-commit";
import { useIsRemoteAhead } from "../model/push-branch";
import { fileOfRow, type PaneFile } from "../model/pane-file";
import { useCommitName } from "../model/use-commit-name";
import { useFileLines } from "../model/use-file-lines";
import { NONE_MEANWHILE, useOpenedCommit, type NameCommit } from "../model/use-opened-commit";
import { hasLeft, usePastCommits } from "../model/use-past-commits";
import { canTakeBack } from "../model/take-back";
import { useRepositoryChanges, type ReadBeside } from "../model/use-repository-changes";
import { FileList } from "./files/FileList";
import { FilesHeading } from "./files/FilesHeading";
import { ListNotice } from "./files/ListNotice";
import type { ListHandle } from "./files/use-file-rows";
import { NO_WORDS, useRowWords } from "./files/use-row-words";
import { HELD_LINE, HeldFiles } from "./held/HeldFiles";
import { CommitForm } from "./form/CommitForm";
import { CommitMade } from "./form/CommitMade";
import { CommitRefused, isRefusal } from "./form/CommitRefused";
import { CommitList, type SearchReturn } from "./history/CommitList";
import { CommitSearch } from "./history/CommitSearch";
import { PastCommitsHeading } from "./history/PastCommitsHeading";
import { CommitPane } from "./pane/CommitPane";
import { LinesPane, type PaneHandle } from "./pane/LinesPane";
import { readingPlace } from "./pane/reading-place";
import { StoppedFiles } from "./stopped/StoppedFiles";
import { useConflicts } from "./stopped/use-conflicts";
import { useStoppedFiles } from "./stopped/use-stopped-files";
import { useStoppedMerge } from "./stopped/use-stopped-merge";
import { MarkedWords } from "./MarkedWords";
import { useDiscards } from "./use-discards";

/** The past commits' heading at the foot of the files. */
const FLOOR = 44;
const DAY_MS = 86_400_000;
/** More files than stand in view under the form in the shortest window: the list can then be narrowed. */
const SEEN_AT_A_LOOK = 8;
const NO_NAMES: ReadonlyMap<string, string> = new Map();
/** What a question on the page is not about. */
const STEPS_BACK = "opacity-(--opacity-stepped-back)";
/** The room at the right of what stands over the list; on a narrow page the column has the page's edge. */
const PLACE_FOLDED = "@fold/page:@max-[1036px]/git:pr-5 @max-fold/page:pr-0";

export interface RepositoryTabHandle {
  /** Reads the files and the bar and shows both at once. `isAfterAct`: the bar did an act. */
  readAll: (isAfterAct: boolean) => Promise<void>;
}

/** The whole repository: every changed file with its lines, the next commit, and all past ones. */
export function RepositoryTab({ ref, vaultPath, documentNames = NO_NAMES, status, document: askedDocument, onDocumentRead, commit: named, nameCommit, readBar, onActed, onPull, listSeat, hasTabs }: {
  ref?: Ref<RepositoryTabHandle>;
  vaultPath: string;
  /** What the reader calls the folder's documents, by path below the folder. */
  documentNames?: ReadonlyMap<string, string>;
  /** The repository as the bar shows it: where a push goes, and what is pushed. */
  status: GitStatusResult;
  /** The slug of a document of the open folder to open among the changed files, once they are read. */
  document?: string;
  onDocumentRead: () => void;
  /** The past commit the address names. */
  commit: string | null;
  nameCommit: NameCommit;
  /** Reads the repository for the bar, which shows it when the files are shown. */
  readBar: () => Promise<ReadBeside>;
  /** An act of this tab was done. */
  onActed: () => void;
  /** The bar's own Pull. */
  onPull: () => void;
  /** In the title bar: where the press that brings the list stands on a narrow page. */
  listSeat: HTMLElement | null;
  /** The page's tabs lie over the start of this one's first row. */
  hasTabs: boolean;
}) {
  const t = useTranslations("atlasGit");
  const format = useFormatter();
  const { read, refresh, listRef } = useRepositoryChanges(vaultPath, readBar);
  const { shown, notice } = read;
  const rows = useMemo(() => shown?.rows ?? [], [shown]);
  /** What Git was stopped in the middle of. Nothing is chosen or committed by file until that is over. */
  const operation = shown?.operation ?? null;
  const stopped = shown?.stopped ?? null;

  const [next, change] = useNextCommit(vaultPath);
  const isCommitWaiting = useTurnWait(vaultPath)?.waiting.includes("commit") ?? false;
  const isRemoteAhead = useIsRemoteAhead(vaultPath, status);
  const { ticks, said, run } = next;
  /** Read inside a press: a row keeps one callback for its life. */
  const now = useRef(rows);
  useEffect(() => {
    now.current = rows;
  });
  useEffect(() => {
    if (!shown) return;
    if (shown.operation !== "merge") change({ notFinished: null });
    endAsked(vaultPath, shown.stopped);
  }, [vaultPath, shown, change]);
  const chooseFiles = useCallback(
    (choose: (ticks: Ticks) => Ticks) => {
      const { ticks: before, said: words } = nextCommitOf(vaultPath);
      change({ ticks: choose(before), said: saidAfterAnEdit(words) });
    },
    [vaultPath, change],
  );
  const onTick = useCallback((path: string, on: boolean) => chooseFiles((before) => setTick(before, now.current, path, on)), [chooseFiles]);
  const onPrepare = (part: Partial<NextCommit>) => {
    merge.forgetPlain();
    change(part.title ? { ...part, ticks: begin(ticks, rows) } : part);
  };

  /** The files that did not go in when the person asked for only those; one ticked since stays in view. */
  const [leftOutOnly, setLeftOutOnly] = useState<ReadonlySet<string> | null>(null);
  const ticked = useMemo(() => rows.reduce((count, row) => count + (isTicked(ticks, row) ? 1 : 0), 0), [rows, ticks]);
  const [narrowing, setNarrowing] = useArrivalMemory<Narrowing>(`${vaultPath}:git-narrowing`, NOT_NARROWED);
  const names = useMemo(() => fromTheTop(documentNames, vaultPath, status.repoRoot), [documentNames, vaultPath, status.repoRoot]);
  const kept = useMemo(() => narrow(rows, narrowing, (row) => documentNameOf(row, names)), [rows, narrowing, names]);
  const listed = useMemo(
    () => (leftOutOnly ? kept.filter((row) => leftOutOnly.has(row.path) || !isTicked(ticks, row)) : kept),
    [kept, leftOutOnly, ticks],
  );
  const tickedInView = kept.reduce((count, row) => count + (isTicked(ticks, row) ? 1 : 0), 0);
  const canNarrow = rows.length > SEEN_AT_A_LOOK || isNarrowed(narrowing);
  const onNarrow = (next: Narrowing) => {
    setNarrowing(next);
    scrollRef.current?.scrollTo({ top: 0 });
  };
  /** The choice of exactly the files in view, made with one press. */
  const only = isNarrowed(narrowing) ? tickOnly(ticks, rows, kept) : null;
  const showLeftOutOnly = (only: boolean) => {
    setLeftOutOnly(only ? new Set(rows.filter((row) => !isTicked(ticks, row)).map((row) => row.path)) : null);
    scrollRef.current?.scrollTo({ top: 0 });
  };

  const [search, setSearch] = useState("");
  const [acts, setActs] = useState(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [returnTo, setReturnTo] = useState<SearchReturn | null>(null);
  const [opened, setOpened] = useOpenedCommit(vaultPath, named, nameCommit, (hash) => {
    if (hash !== null && search.trim() === "") setReturnTo({ hash, merge: null, scrollTop: scrollRef.current?.scrollTop ?? 0, align: "auto" });
  });
  const past = usePastCommits(vaultPath, shown === null ? undefined : shown.head, search, acts, (before, now) => {
    // On no branch, as in a bisect, a commit missing here may well stand on the one left behind.
    if (opened && shown?.branch && hasLeft(opened.hash, before, now)) setOpened(null, { replace: true });
  });
  const name = useCommitName(vaultPath, shown?.head);

  const sectionRef = useRef<HTMLElement | null>(null);
  const { read: readName } = name;
  /** After an act, wherever it was pressed, the name and the commits are read too. */
  const readAll = useCallback(
    async (isAfterAct: boolean) => {
      await Promise.all([refresh(isAfterAct), isAfterAct ? readName() : null]);
      if (isAfterAct) setActs((before) => before + 1);
    },
    [refresh, readName],
  );
  useImperativeHandle(ref, () => ({ readAll }), [readAll]);
  const readAgain = () => {
    onActed();
    return readAll(true);
  };

  const keptScroll = useKeptScroll(`${vaultPath}:git-repository`, scrollRef);
  const commitsRef = useRef<HTMLDivElement | null>(null);
  const [room, setRoom] = useState(0);
  useEffect(() => {
    const column = scrollRef.current;
    if (!column) return undefined;
    const observer = new ResizeObserver(() => setRoom(column.clientWidth));
    observer.observe(column);
    return () => observer.disconnect();
  }, []);
  const [areCommitsUp, setCommitsUp] = useState(false);
  /** One more than the heading's height, or its rule and the files' own would touch. */
  const commitsTop = () => (commitsRef.current?.offsetTop ?? 0) - FLOOR + 1;
  const bringCommitsUp = () => scrollRef.current?.scrollTo({ top: commitsTop() });
  const isClean = shown !== null && shown.total === 0 && operation === null;
  const openCommit = useCallback(
    (hash: string, changedMeanwhile = NONE_MEANWHILE) => {
      readingPlace(vaultPath, hash).forget();
      setOpened({ hash, changedMeanwhile });
    },
    [vaultPath, setOpened],
  );

  const lines = useFileLines(vaultPath, null, read.shownAtMs);
  const stalePaths = useMemo(
    () => new Set(rows.filter((row) => (lines.state.seen.has(row.path) || lines.state.held.has(row.path)) && isStale(fileOfRow(row), lines.state)).map((row) => row.path)),
    [rows, lines.state],
  );
  const { keepListed: keepLines } = lines;
  useEffect(() => {
    // A file that is away while another Git writes may be back in a moment, so its tick stays.
    if (!shown || shown.lock) return;
    change({ ticks: keepListed(nextCommitOf(vaultPath).ticks, shown.rows) });
    keepLines(new Set(shown.rows.map((row) => row.path)));
  }, [vaultPath, shown, change, keepLines]);
  const [inView, setInView] = useArrivalMemory<string | null>(`${vaultPath}:git-in-view`, null);
  const filesRef = useRef<ListHandle | null>(null);
  const restRef = useRef<ListHandle | null>(null);
  const ownRef = useRef<ListHandle | null>(null);
  const commitListRef = useRef<Pick<ListHandle, "focus"> | null>(null);
  const linesRef = useRef<PaneHandle | null>(null);
  /** The list follows the reading: a row out of sight is brought in, by a jump. */
  const readOn = useCallback(
    (path: string) => {
      setInView(path);
      for (const list of [filesRef, restRef, ownRef]) list.current?.show(path);
    },
    [setInView],
  );
  const openFile = useCallback(
    (path: string, options?: { replace: boolean }) => {
      setOpened(null, options);
      setInView(path);
      // Not there while a commit is open: it is then drawn with this file at its top.
      if (!linesRef.current) readingPlace(vaultPath, null).forget();
      linesRef.current?.jump(path);
    },
    [vaultPath, setOpened, setInView],
  );
  const intent = useFocusIntent();
  const readFile = useCallback(
    (path: string, options?: { replace: boolean }) => {
      openFile(path, options);
      intent.step(() => {
        linesRef.current?.focusHeading(path);
        return linesRef.current !== null;
      });
    },
    [openFile, intent],
  );
  const [arrivedAtMs] = useState(() => Date.now());
  // The list kept from an earlier visit may be older than the edit, so only a new one says it is not there.
  const isAnswered = read.shownAtMs >= arrivedAtMs || read.notice?.kind === "readFailed";
  const askedPath = askedDocument && shown ? (rowOfDocument(rows, `${askedDocument}.md`, status.repoRoot, vaultPath)?.path ?? null) : null;
  const openAsked = useEffectEvent((path: string | null) => {
    if (path) {
      if (!listed.some((row) => row.path === path)) {
        setNarrowing(NOT_NARROWED);
        setLeftOutOnly(null);
      }
      readFile(path, { replace: true });
    }
    onDocumentRead();
  });
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- an address asks once, then gives up its document
    if (askedDocument && (askedPath !== null || isAnswered)) openAsked(askedPath);
  }, [askedDocument, askedPath, isAnswered]);
  const wordsOfRow = useRowWords();
  const toast = useToast();
  const revealFailure = useRevealFailure();
  const openInEditor = (path: string) => void gitOpenInEditor(vaultPath, path).catch((error: unknown) => toast.show(revealFailure(error), "error"));
  const tickOf = (file: PaneFile) => (file.row === null || file.row.noTick || operation !== null ? null : { ticked: isTicked(ticks, file.row), onTick });
  // A stale file says so in a whole sentence under its heading, so the row's short one stays out.
  const rowsByPath = useMemo(() => new Map(rows.map((row) => [row.path, row])), [rows]);
  const atStop = useStoppedFiles(vaultPath, shown, rowsByPath);
  const wordsOf = ({ row, path, conflict }: PaneFile) => {
    if (row) return wordsOfRow(row, { ticked: isTicked(ticks, row), late: isLate(ticks, row), stale: false, atFinish: operation !== null });
    const read = conflict ? undefined : rowsByPath.get(path);
    return read ? { ...wordsOfRow(read, { ticked: true, late: false, stale: false }), reason: null } : NO_WORDS;
  };
  const isReading = useDelayedVisible(shown === null && notice === null);
  const time = (atMs: number) =>
    format.dateTime(new Date(atMs), {
      hour: "numeric",
      minute: "2-digit",
      ...(read.shownAtMs - atMs > DAY_MS ? { month: "long", day: "numeric" } : {}),
    });
  /** Conflicts that no merge or other act explains, still to be settled: by their marks, or without any. */
  const unsettled = shown?.operation === null ? rows.filter((row) => row.noTick === "conflict") : [];
  const hasMarks = (row: GitChangedRow) => row.kind === "text" && row.added !== null;

  const titleRef = useRef<HTMLInputElement | null>(null);
  const placeRef = useRef<HTMLDivElement | null>(null);
  const way: PushWay = { branch: shown?.branch ?? null, upstream: status.upstream, isFirst: status.upstream === null };
  const canPush = status.upstream !== null || (status.hasOrigin === true && status.detached !== true);
  const [justMade, setJustMade] = useState<string | null>(null);
  const forgetMade = useCallback(() => setJustMade(null), []);
  const outcome = run?.outcome ?? null;
  /** Lands what a press came to only after the files and the bar are read again, whoever pressed it and when. */
  const landWhenRead = useEffectEvent(async (isOver: () => boolean) => {
    const hadFocus = placeRef.current?.contains(document.activeElement) ?? false;
    await readAgain();
    if (isOver()) return;
    const landed = landRun(nextCommitOf(vaultPath));
    changeNextCommit(vaultPath, landed);
    if (outcome?.kind !== "answered" || outcome.answer.state !== "committed" || run?.of === "push") return;
    setJustMade(outcome.answer.hash);
    setLeftOutOnly(null);
    setNarrowing(NOT_NARROWED);
    if (hadFocus) intent.focus(() => titleRef.current ?? placeRef.current?.querySelector<HTMLElement>("button"), { preventScroll: true });
  });
  useEffect(() => {
    if (!outcome) return undefined;
    let isOver = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it sets state only after the reads it waits for
    void landWhenRead(() => isOver);
    return () => {
      isOver = true;
    };
  }, [outcome]);

  const tickedRows = () => rows.filter((row) => isTicked(ticks, row));
  /** The state the person saw: that of the lines they read, else of the row. */
  const shownStamp = (row: GitChangedRow) => lines.state.seen.get(row.path)?.stamp ?? row.stamp;
  const listedFiles = useMemo(() => (operation === null ? listed.map(fileOfRow) : atStop.files), [operation, listed, atStop.files]);
  const discards = useDiscards({
    vaultPath,
    listed: listedFiles,
    isCommitOpen: opened !== null,
    canPress: run === null,
    stampOf: shownStamp,
    chosenOf: (row) => (ticks.begun || ticks.byHand.has(row.path) ? isTicked(ticks, row) : null),
    readAgain,
    linesRef,
    sectionRef,
    onOpen: openFile,
    onActed: () => {
      mergeActs.change(vaultPath, { said: null });
      changeNextCommit(vaultPath, { said: saidAfterAnEdit(nextCommitOf(vaultPath).said), notFinished: null });
    },
    onRenew: (path) => {
      lines.renew(path);
      void refresh(true);
    },
    onShowInFolder: openInEditor,
    onBack: (path, chosen) => {
      if (chosen === null) return;
      const { ticks: before } = nextCommitOf(vaultPath);
      changeNextCommit(vaultPath, { ticks: { ...before, byHand: new Map(before.byHand).set(path, chosen) } });
    },
  });
  const { files } = discards;
  const hasHeld = discards.held.acts.length > 0;
  /** The commit beside the list; with nothing uncommitted the newest, until the person opens another. */
  const isNothingToRead = isClean || (stopped !== null && listedFiles.length === 0);
  const commitShown = opened?.hash ?? (isNothingToRead && !discards.hasResult ? past.newest : null);

  const conflicts = useConflicts({
    vaultPath,
    stopped,
    listReadAtMs: read.shownAtMs,
    branch: shown?.branch ?? null,
    askLines: lines.askNear,
    discards,
    canPress: run === null,
    linesRef,
    onEditor: openInEditor,
  });
  const merge = useStoppedMerge({
    vaultPath,
    stopped,
    shown,
    name,
    next,
    placeRef,
    isActing: discards.isActing,
    readAgain: () => Promise.all([readAgain(), discards.readHeld()]),
    onFirstOpen: (path) => {
      openFile(path);
      filesRef.current?.focus(path);
    },
    onPutBack: discards.onPutBackAborted,
  });

  const isAbortAsked = merge.onCancel !== null;
  const list = useFoldedList(shown !== null && (commitShown !== null || files.length > 0), "[data-row-index]");
  const listId = useId();
  const { showList, showContent } = list;
  /** Where the history stood when a search began, and the commit then open. */
  const beforeSearch = useRef({ scrollTop: 0, opened: commitShown });
  const onSearch = (text: string) => {
    showList();
    const [wasOn, isOn] = [search.trim() !== "", text.trim() !== ""];
    if (!wasOn && isOn) {
      beforeSearch.current = { scrollTop: scrollRef.current?.scrollTop ?? 0, opened: commitShown };
      setReturnTo(null);
      bringCommitsUp();
    } else if (wasOn && !isOn) {
      const hash = commitShown === beforeSearch.current.opened ? null : commitShown;
      const merge = past.shown?.commits.find((commit) => commit.hash === hash)?.broughtBy?.hash ?? null;
      setReturnTo({ hash, merge, scrollTop: beforeSearch.current.scrollTop, align: "center" });
    }
    setSearch(text);
  };
  const onOpenFirst = () =>
    past.whenFound((found) => {
      const first = found.commits[0];
      if (!first) return;
      openCommit(first.hash);
      showContent();
    });
  const readRow = useCallback(
    (path: string) => {
      showContent();
      readFile(path);
    },
    [showContent, readFile],
  );
  const away = list.isShown ? null : FOLDED_AWAY;
  const pastCount = past.shown ? (past.shown.more ? `${past.shown.commits.length}+` : past.shown.commits.length) : null;

  const onCommit = () => {
    fileActs.change(vaultPath, { asked: null, said: null });
    merge.forget();
    name.forgetSaid();
    void commit(vaultPath, {
      subject: next.title.trim(),
      description: next.description?.trim() || null,
      files: tickedRows().map((row) => ({ path: row.path, oldPath: row.oldPath, stamp: shownStamp(row) })),
      leftOut: leftOutOf(ticks, rows),
      runsHooks: shown?.hooks.commit ?? false,
      pushesToo: next.pushesToo && canPush,
      way,
    });
  };
  const staleTicked = [...stalePaths].filter((path) => rows.some((row) => row.path === path && isTicked(ticks, row)));
  const made = said?.kind === "answered" && said.answer.state === "committed" ? { answer: said.answer, push: said.push, branch: said.branch, endsMerge: said.endsMerge === true } : null;
  const standing = made ? commitStanding({ hash: made.answer.hash, branch: made.branch }, status, shown?.branch ?? null, past.plain) : "notSeen";
  const madeWords = merge.aborted ?? (made ? (
    <CommitMade
      made={made.answer}
      push={made.push}
      endsMerge={made.endsMerge}
      // With nothing left to push on the branch that holds it the bar, or a pull and a push, sent it too.
      isPushed={made.push.state === "done" || (standing === "here" && status.upstream !== null && status.ahead === 0)}
      standing={standing}
      needsPull={isRemoteAhead || (status.behind ?? 0) > 0}
      onPull={onPull}
      onOpen={() => {
        showContent();
        openCommit(made.answer.hash, made.answer.alsoHeld.map((file) => file.path));
      }}
      // Refused once, a pull may lie on top by now; one held back sends exactly the commit it names.
      onPush={() => void pushCommitted(vaultPath, (made.push.state === "failed" ? status.headHash : null) ?? made.answer.hash, way)}
    />
  ) : null);

  const again = () => void refresh(true);
  return (
    <section
      ref={sectionRef}
      data-testid="git-repository"
      data-folder={vaultPath}
      onKeyDownCapture={(event) => {
        const cancel = discards.isAsking ? discards.onCancel : conflicts.isAsking ? conflicts.onCancel : merge.onCancel;
        if (event.key !== "Escape" || !cancel) return;
        event.stopPropagation();
        cancel();
      }}
      className="flex min-h-0 flex-1 @max-fold/page:flex-col @fold/page:@max-[1036px]/git:[--git-code-gutter:var(--git-code-gutter-narrow)] @max-fold/page:[--git-code-gutter:--spacing(17)] [--git-edge:max(2.5rem,min(4.5rem,calc((100cqw-var(--page-max))/2+2.5rem)))]"
    >
      {listSeat ? createPortal(
        <PageListButton list={list} controls={listId} name={commitShown !== null || isClean ? "commits" : "files"} count={commitShown !== null || isClean ? pastCount : (shown?.total ?? null)} />,
        listSeat,
      ) : null}
      <div
        id={listId}
        onClickCapture={list.onClickCapture}
        className={cn(
          "flex w-[calc(var(--git-edge)+var(--git-list-w))] shrink-0 flex-col pl-(--git-edge) @max-[1036px]/git:w-[calc(var(--git-edge)+var(--git-list-w-narrow))] @min-[1636px]/git:w-[calc(var(--git-edge)+var(--git-list-w-wide))]",
          "@max-fold/page:w-full",
          list.isShown ? "@max-fold/page:min-h-0 @max-fold/page:flex-1 @max-fold/page:pr-(--git-edge)" : "@max-fold/page:px-0",
          (discards.isAsking || conflicts.isAsking) && STEPS_BACK,
        )}
      >
        <div className={cn("flex h-(--page-toolbar-height) shrink-0 items-center justify-end pr-5 @max-fold/page:pr-0", !list.isShown && "@max-fold/page:px-(--git-edge)")}>
          {shown && shown.head !== null ? (
            <CommitSearch
              search={search}
              onSearch={onSearch}
              onOpenFirst={onOpenFirst}
              onEnterList={() => {
                const first = past.shown?.commits[0];
                if (first) commitListRef.current?.focus(first.hash);
              }}
              className={hasTabs ? "w-46 @max-[1036px]/git:w-40" : "w-full"}
            />
          ) : null}
        </div>
        {operation !== null ? (
          <div ref={placeRef} className={cn("shrink-0 pt-2 pr-5", PLACE_FOLDED, !list.isShown && "@max-fold/page:border-b @max-fold/page:border-[color:var(--color-divider)] @max-fold/page:px-(--git-edge) @max-fold/page:pb-3")}>
            {merge.place}
            {listedFiles.length > 0 || (stopped?.clean ?? 0) > 0 || atStop.own.length > 0 ? (
              <div className={cn("flex h-10 shrink-0 items-center border-b border-[color:var(--color-divider)]", away, isAbortAsked && STEPS_BACK)}>
                <h2 className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
                  {stopped && stopped.files.length > 0 ? t("merge.conflicts", { count: stopped.files.length }) : t("files.title")}
                </h2>
              </div>
            ) : null}
          </div>
        ) : shown && !isClean ? (
          <div ref={placeRef} className={cn("shrink-0 pt-2 pr-5", PLACE_FOLDED, !list.isShown && "@max-fold/page:pt-0")}>
            <CommitForm
              isOverLines={!list.isShown}
              next={next}
              isWaiting={isCommitWaiting}
              onChange={onPrepare}
              branch={shown.branch}
              isDetached={shown.detached}
              ticked={ticked}
              stalePaths={staleTicked}
              canPush={canPush}
              skipsPushHook={shown.hooks.prePush}
              name={name}
              titleRef={titleRef}
              made={madeWords}
              onCommit={onCommit}
              onStop={() => stopCommit(vaultPath)}
              onReadAgain={() => {
                staleTicked.forEach(lines.renew);
                change({ said: saidAfterAnEdit(said) });
              }}
              onChooseFiles={() => {
                showList();
                placeRef.current?.querySelector<HTMLElement>('[data-testid="git-tick-all"]')?.focus();
              }}
            />
            <FilesHeading
              className={away}
              ticked={tickedInView}
              leftOut={kept.length - tickedInView}
              isLeftOutOnly={leftOutOnly !== null}
              onToggleAll={() => chooseFiles((before) => toggleAll(before, rows, kept))}
              onLeftOutOnly={showLeftOutOnly}
              only={only && { count: only.count, onPress: () => chooseFiles((before) => tickOnly(before, rows, kept)?.ticks ?? before) }}
              narrowing={canNarrow ? { ...narrowing, hasOthers: narrowing.documentsOnly || (rows.some((row) => row.document) && rows.some((row) => !row.document)) } : null}
              onNarrow={onNarrow}
            />
          </div>
        ) : isClean ? (
          <div ref={placeRef} className={cn("shrink-0 pr-5", PLACE_FOLDED)}>
            {madeWords || (said && isRefusal(said)) ? (
              <div role={madeWords ? "status" : "alert"} className={cn("pt-2", !list.isShown && "@max-fold/page:border-b @max-fold/page:border-[color:var(--color-divider)] @max-fold/page:px-(--git-edge) @max-fold/page:py-3")}>
                {madeWords ?? (said ? <CommitRefused said={said} branch={shown?.branch ?? null} /> : null)}
              </div>
            ) : null}
            <div className={cn("empty:hidden", hasHeld && "border-b border-[color:var(--color-border-soft)] pb-2", away)}><HeldFiles {...discards.held} room={room} column={null} /></div>
          </div>
        ) : null}
        <div
          ref={keptScroll}
          data-testid="git-column"
          onScroll={(event) => setCommitsUp(event.currentTarget.scrollTop >= commitsTop() - 1)}
          className={cn("relative -ml-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pl-3 [scrollbar-width:none]", away, isAbortAsked && STEPS_BACK)}
        >
          <div className={cn("pr-5", PLACE_FOLDED)}>
            {isReading ? <ListNotice live>{t("loading")}</ListNotice> : null}
            {notice?.kind === "readFailed" ? (
              <ListNotice live onAgain={again}>
                {shown ? t("files.readFailed", { time: time(read.shownAtMs) }) : t("loadError")}
              </ListNotice>
            ) : notice?.kind === "gitBusy" ? (
              <ListNotice live>{t("files.gitBusy")}</ListNotice>
            ) : notice?.kind === "lockLeft" ? (
              <ListNotice live>{t("files.lockLeft", { time: time(notice.sinceMs), file: notice.file })}</ListNotice>
            ) : read.isSlow ? (
              <ListNotice onAgain={again}>{t("stale.at", { time: time(read.shownAtMs) })}</ListNotice>
            ) : null}
            {shown && shown.total > shown.rows.length ? (
              <ListNotice>{t("files.tooMany", { total: shown.total, shown: shown.rows.length })}</ListNotice>
            ) : null}
            {unsettled.some(hasMarks) ? <ListNotice><MarkedWords says="files.conflictNoAct" /></ListNotice> : null}
            {unsettled.some((row) => !hasMarks(row)) ? <ListNotice>{t("files.conflictNoActTerminal")}</ListNotice> : null}
            {operation === null && rows.length > 0 && listed.length === 0 && isNarrowed(narrowing) ? (
              <ListNotice live press={{ label: t("files.showAll"), run: () => onNarrow(NOT_NARROWED) }}>{t("files.noMatch")}</ListNotice>
            ) : null}
            {shown && !isClean ? (
              <>
                <div ref={listRef}>
                  {operation !== null ? (
                    stopped ? (
                      <StoppedFiles
                        conflictsRef={filesRef}
                        restRef={restRef}
                        ownRef={ownRef}
                        stopped={stopped}
                        names={names}
                        rest={atStop.rest}
                        isRestOpen={atStop.isRestOpen}
                        onRestOpen={atStop.setRestOpen}
                        own={atStop.own}
                        isOwnOpen={atStop.isOwnOpen}
                        onOwnOpen={atStop.setOwnOpen}
                        inView={commitShown === null ? inView : null}
                        room={room}
                        floor={hasHeld ? FLOOR + HELD_LINE : FLOOR}
                        scrollRef={scrollRef}
                        onOpen={openFile}
                        onRead={readRow}
                      />
                    ) : null
                  ) : (
                    <FileList
                      ref={filesRef}
                      label={t("files.title")}
                      rows={listed}
                      names={names}
                      ticks={ticks}
                      stalePaths={stalePaths}
                      inView={commitShown === null ? inView : null}
                      isActing={run !== null || discards.isActing}
                      room={room}
                      floor={hasHeld ? FLOOR + HELD_LINE : FLOOR}
                      scrollRef={scrollRef}
                      onTick={onTick}
                      onOpen={openFile}
                      onRead={readRow}
                    />
                  )}
                </div>
                <HeldFiles {...discards.held} room={room} column={{ ref: scrollRef, foot: FLOOR }} />
                <div
                  data-closes-up=""
                  className={cn(
                    "sticky bottom-0 z-1 flex h-11 items-center gap-2 bg-[color:var(--color-canvas)]",
                    // One rule stands over both while the held files are one line on it.
                    (!hasHeld || discards.held.isOpen) && "mt-5 border-t border-[color:var(--color-border-soft)]",
                  )}
                >
                  <PastCommitsHeading isUp={areCommitsUp} onPress={() => (areCommitsUp ? scrollRef.current?.scrollTo({ top: 0 }) : bringCommitsUp())} />
                </div>
              </>
            ) : null}
            {past.failed ? <ListNotice live onAgain={past.retry}>{t("stale.commits")}</ListNotice> : null}
            {past.shown && past.shown.commits.length === 0 ? (
              <p role="status" className="pt-5 pr-3 text-body text-[color:var(--color-text-secondary)]">
                {past.shown.query === null
                  ? isClean ? t("history.nothingYet") : t("history.noCommits", { count: ticked })
                  : t("history.noMatch", { query: past.shown.query })}
              </p>
            ) : null}
          </div>
          <div ref={commitsRef} data-closes-up="" className="pb-4">
            {past.shown && past.shown.commits.length > 0 ? (
              <CommitList
                ref={commitListRef}
                vaultPath={vaultPath}
                upstream={status.upstream !== null && status.upstreamHash ? { name: status.upstream, hash: status.upstreamHash } : null}
                past={past.shown}
                ownName={name.identity?.name ?? null}
                opened={commitShown}
                made={justMade}
                onMadeShown={forgetMade}
                room={room}
                scrollRef={scrollRef}
                returnTo={returnTo}
                onReturned={() => setReturnTo(null)}
                onOpen={openCommit}
                onNearEnd={past.readMore}
                onEscape={() => {
                  if (rows.length > 0) setOpened(null);
                }}
              />
            ) : null}
          </div>
        </div>
      </div>
      <div className={cn("flex min-w-0 flex-1 @max-fold/page:min-h-0", list.isShown && FOLDED_AWAY, isAbortAsked && STEPS_BACK)}>
        {commitShown !== null ? (
          <CommitPane
            vaultPath={vaultPath}
            hash={commitShown}
            changedMeanwhile={opened?.changedMeanwhile ?? NONE_MEANWHILE}
            takesBack={canTakeBack(opened?.hash ?? null, status, past.plain)}
            onOpen={openCommit}
            onEscape={() => {
              showList();
              commitListRef.current?.focus(commitShown);
            }}
            onGone={() => setOpened(null, { replace: true })}
          />
        ) : files.length > 0 ? (
          <LinesPane
            ref={linesRef}
            vaultPath={vaultPath}
            commit={null}
            label={t("files.title")}
            files={files}
            lines={{ ...lines, askNear: conflicts.askNear }}
            startAt={inView}
            tickOf={tickOf}
            wordsOf={wordsOf}
            onInView={readOn}
            onEditor={openInEditor}
            acts={conflicts.paneActs}
            onEscape={() => {
              if (inView === null) return;
              showList();
              for (const list of [filesRef, restRef, ownRef]) list.current?.focus(inView);
            }}
          />
        ) : (
          <div className="min-w-0 flex-1 rounded-tl-card bg-[color:var(--color-elevated)] @max-fold/page:rounded-none" />
        )}
      </div>
    </section>
  );
}
