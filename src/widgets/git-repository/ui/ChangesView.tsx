import { useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useFormatter, useTranslations } from "use-intl";

import type { CommitName } from "@/features/commit-author";
import { useAccountMismatch } from "@/features/git-accounts";
import { useTurnWait } from "@/shared/lib/git/repository/turn-wait";
import { cn } from "@/shared/lib/cn";
import { gitListColumn } from "@/shared/ui/surfaces/git-list-column";
import { gitOpenInEditor, type GitChangedRow } from "@/shared/lib/git/repository/changes";
import type { GitStatusResult } from "@/shared/lib/git/tauri-git";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { calendarDaysBetween } from "@/shared/lib/locale-text/calendar-days";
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
import { commit, pushCommitted, stopCommit, wordsHaveStood, type PushWay } from "../model/commit-press";
import { isStale } from "../model/file-lines";
import { fileActs } from "../model/file-acts";
import { endAsked, mergeActs } from "../model/merge-acts";
import { changeNextCommit, landRun, nextCommitOf, saidAfterAnEdit, useNextCommit, type NextCommit } from "../model/next-commit";
import { useIsRemoteAhead } from "../model/push-branch";
import { fileOfRow, type PaneFile } from "../model/pane-file";
import { settleReadings } from "../model/read-files";
import { useFileLines } from "../model/use-file-lines";
import { NONE_MEANWHILE, type OpenedCommit } from "../model/use-opened-commit";
import { usePastCommits } from "../model/use-past-commits";
import type { RepositoryChanges } from "../model/use-repository-changes";
import { FileList } from "./files/FileList";
import { FilesHeading } from "./files/FilesHeading";
import { HeadLine } from "./HeadLine";
import { useIsSideFolded } from "./PlacesOver";
import { ListNotice } from "./files/ListNotice";
import type { ListHandle } from "./files/use-file-rows";
import { NO_WORDS, useRowWords } from "./files/use-row-words";
import { HELD_LINE, HeldFiles } from "./held/HeldFiles";
import { AccountMismatchLine } from "./form/AccountMismatchLine";
import { CommitForm } from "./form/CommitForm";
import { CommitMade } from "./form/CommitMade";
import { CommitRefused, isRefusal } from "./form/CommitRefused";
import { LinesPane, type PaneHandle } from "./pane/LinesPane";
import { readingPlace } from "./pane/reading-place";
import { StoppedFiles } from "./stopped/StoppedFiles";
import { useConflicts } from "./stopped/use-conflicts";
import { useStoppedFiles } from "./stopped/use-stopped-files";
import type { MergeCame } from "./stopped/StoppedMerge";
import { useStoppedMerge } from "./stopped/use-stopped-merge";
import { LastCommit } from "./history/LastCommit";
import { CommitPane } from "./pane/CommitPane";
import { MarkedWords } from "./MarkedWords";
import { EMPTY_PAGE, LIST_AND_PAGE, LIST_END } from "./section-class";
import { useDiscards } from "./use-discards";
import { useWidth } from "./use-width";

/** More files than stand in view under the form in the shortest window: the list can then be narrowed. */
const SEEN_AT_A_LOOK = 8;
const NO_HEARER = () => {};
/** What a question on the page is not about. */
const STEPS_BACK = "opacity-(--opacity-stepped-back)";
/** Every uncommitted file with its lines, and the next commit. */
export function ChangesView({ vaultPath, documentNames, status, changes: { read, refresh, listRef }, name, acts, readAgain, document: askedDocument, onDocumentRead, onOpenCommit, onPull, said: saidOfStash, saidUnder, result, mergeCame, toSee, onSeen, listSeat }: {
  vaultPath: string;
  /** What the reader calls the folder's documents, by path below the folder. */
  documentNames: ReadonlyMap<string, string>;
  /** The repository as the bar shows it: where a push goes, and what is pushed. */
  status: GitStatusResult;
  changes: RepositoryChanges;
  name: CommitName;
  /** What a person did since they arrived. */
  acts: number;
  /** What bringing a stash back came to, over the files. */
  said: ReactNode;
  /** What else is to be known of it, under that row. */
  saidUnder: ReactNode;
  /** What the last act opened here, whose words stand over the list. */
  result: object | null;
  /** Why a merge pressed on this page has no commit yet. */
  mergeCame: MergeCame | null;
  /** Reads everything after an act of this page, and shows it `notBefore` that has settled. */
  readAgain: (notBefore?: Promise<void>) => Promise<void>;
  /** The slug of a document of the open folder to open among the changed files, once they are read. */
  document?: string;
  onDocumentRead: () => void;
  /** The commit just made, opened in the history. */
  onOpenCommit: (opened: OpenedCommit) => void;
  /** The bar's own Pull. */
  onPull: () => void;
  /** A file to open once the files are read. */
  toSee: string | null;
  onSeen: () => void;
  /** In the title bar: where the press that brings the list stands on a narrow page. */
  listSeat: HTMLElement | null;
}) {
  const t = useTranslations("atlasGit");
  const format = useFormatter();
  const { shown, notice } = read;
  const rows = useMemo(() => shown?.rows ?? [], [shown]);
  /** What Git was stopped in the middle of. Nothing is chosen or committed by file until that is over. */
  const operation = shown?.operation ?? null;
  const stopped = shown?.stopped ?? null;

  const [next, change] = useNextCommit(vaultPath);
  const isCommitWaiting = useTurnWait(vaultPath)?.waiting.includes("commit") ?? false;
  const isRemoteAhead = useIsRemoteAhead(vaultPath, status);
  const { ticks, said, run } = next;
  const mismatch = useAccountMismatch(vaultPath, shown?.head, () => void readAgain());
  const mismatchLine = mismatch === null ? null : <AccountMismatchLine mismatch={mismatch} identity={name.identity} />;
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
  const linesInView = kept.reduce((sum, row) => ({ added: sum.added + (row.added ?? 0), removed: sum.removed + (row.removed ?? 0) }), { added: 0, removed: 0 });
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

  const scrollRef = useRef<HTMLDivElement | null>(null);
  // The history is read ahead here, and says whether the commit just made still stands on the branch.
  const past = usePastCommits(vaultPath, { id: null, head: shown === null ? undefined : shown.head }, "", acts, true, NO_HEARER);

  const sectionRef = useRef<HTMLElement | null>(null);
  const keptScroll = useKeptScroll(`${vaultPath}:git-repository`, scrollRef);
  const room = useWidth(scrollRef);
  const isClean = shown !== null && shown.total === 0 && operation === null;
  /** With nothing to commit the page is of what was committed last, so it is never an empty window. */
  const lastCommit = isClean ? (past.plain?.commits.find(({ hash }) => hash === shown.head) ?? null) : null;
  const lastRef = useRef<HTMLButtonElement | null>(null);
  const openLast = (hash: string) => onOpenCommit({ hash, changedMeanwhile: NONE_MEANWHILE });
  const lines = useFileLines(vaultPath, null, read.shownAtMs);
  const stalePaths = useMemo(
    () => new Set(rows.filter((row) => (lines.state.seen.has(row.path) || lines.state.held.has(row.path)) && isStale(fileOfRow(row), lines.state)).map((row) => row.path)),
    [rows, lines.state],
  );
  const { keepListed: keepLines } = lines;
  // Before the paint, or a file that the person's own act changed would say for a moment that somebody changed it.
  useLayoutEffect(() => {
    if (shown && !shown.lock) settleReadings(vaultPath, new Map(shown.rows.map((row) => [row.path, row.stamp])));
  }, [vaultPath, shown]);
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
    (path: string) => {
      setInView(path);
      linesRef.current?.jump(path);
    },
    [setInView],
  );
  const intent = useFocusIntent();
  const readFile = useCallback(
    (path: string) => {
      openFile(path);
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
      readFile(path);
    }
    onDocumentRead();
  });
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- an address asks once, then gives up its document
    if (askedDocument && (askedPath !== null || isAnswered)) openAsked(askedPath);
  }, [askedDocument, askedPath, isAnswered]);
  const seePath = useEffectEvent((path: string) => {
    if (rows.some((row) => row.path === path)) {
      if (!listed.some((row) => row.path === path)) {
        setNarrowing(NOT_NARROWED);
        setLeftOutOnly(null);
      }
      readFile(path);
    }
    onSeen();
  });
  const isShown = shown !== null;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a press asks once, then the file is only one of them
    if (toSee !== null && isShown) seePath(toSee);
  }, [toSee, isShown]);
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
      ...(calendarDaysBetween(atMs, read.shownAtMs) > 0 ? { month: "long", day: "numeric" } : {}),
    });
  /** Conflicts that no merge or other act explains, still to be settled: by their marks, or without any. */
  const unsettled = shown?.operation === null ? rows.filter((row) => row.noTick === "conflict") : [];
  const hasMarks = (row: GitChangedRow) => row.kind === "text" && row.added !== null;

  const titleRef = useRef<HTMLInputElement | null>(null);
  const placeRef = useRef<HTMLDivElement | null>(null);
  const way: PushWay = { branch: shown?.branch ?? null, upstream: status.upstream, isFirst: status.upstream === null };
  const canPush = status.upstream !== null || (status.hasOrigin === true && status.detached !== true);
  const outcome = run?.outcome ?? null;
  /** Lands what a press came to only after the files and the bar are read again, whoever pressed it and when. */
  const landWhenRead = useEffectEvent(async (isOver: () => boolean) => {
    const hadFocus = placeRef.current?.contains(document.activeElement) ?? false;
    await readAgain(wordsHaveStood(run));
    if (isOver()) return;
    const landed = landRun(nextCommitOf(vaultPath));
    changeNextCommit(vaultPath, landed);
    if (outcome?.kind !== "answered" || outcome.answer.state !== "committed" || run?.of === "push") return;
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
    came: mergeCame,
    stopped,
    shown,
    name,
    mismatch: mismatchLine,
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
  const list = useFoldedList(files.length > 0, "[data-row-index]", { result });
  const isSideFolded = useIsSideFolded();
  const listId = useId();
  const { showList, showContent } = list;
  const readRow = useCallback(
    (path: string) => {
      showContent();
      readFile(path);
    },
    [showContent, readFile],
  );
  const away = list.isShown ? null : FOLDED_AWAY;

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
  /** Over the files of another branch its words would say that these are committed. One whose push failed still has that to say. */
  const isMadeElsewhere = made !== null && made.branch !== null && status.branch !== made.branch && shown?.branch !== made.branch && made.push.state !== "failed";
  const madeWords = merge.aborted ?? (made && !isMadeElsewhere ? (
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
        readingPlace(vaultPath, made.answer.hash).forget();
        onOpenCommit({ hash: made.answer.hash, changedMeanwhile: made.answer.alsoHeld.map((file) => file.path) });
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
      className={LIST_AND_PAGE}
    >
      {listSeat ? createPortal(
        <PageListButton list={list} controls={listId} name="files" count={shown?.total ?? null} />,
        listSeat,
      ) : null}
      <div
        id={listId}
        onClickCapture={list.onClickCapture}
        className={cn(
          gitListColumn(isSideFolded),
          list.isShown ? "@max-fold/page:min-h-0 @max-fold/page:flex-1 @max-fold/page:pr-[calc(var(--git-edge)-var(--area-gap))]" : "@max-fold/page:px-0",
          (discards.isAsking || conflicts.isAsking) && STEPS_BACK,
        )}
      >
        <HeadLine kind="changes" className={cn(LIST_END, away)} />
        {operation !== null ? (
          <div ref={placeRef} className={cn("shrink-0 pt-3.5", LIST_END, !list.isShown && "@max-fold/page:px-[calc(var(--git-edge)-var(--area-gap))] @max-fold/page:pb-3")}>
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
          <div ref={placeRef} className={cn("shrink-0", isSideFolded ? "pt-0" : "pt-2.5", LIST_END, !list.isShown && "@max-fold/page:pt-0")}>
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
              mismatch={mismatchLine}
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
              said={saidOfStash}
              saidUnder={saidUnder}
              total={isNarrowed(narrowing) ? kept.length : shown.total}
              lines={linesInView}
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
          <div ref={placeRef} className={cn("shrink-0", LIST_END)}>
            {madeWords || (said && isRefusal(said)) ? (
              <div role={madeWords ? "status" : "alert"} className={cn("pt-3.5", !list.isShown && "@max-fold/page:px-[calc(var(--git-edge)-var(--area-gap))] @max-fold/page:py-3")}>
                {madeWords ?? (said ? <CommitRefused said={said} branch={shown?.branch ?? null} /> : null)}
              </div>
            ) : null}
            <div className={cn("empty:hidden", hasHeld && "border-b border-[color:var(--color-border-soft)] pb-2", away)}><HeldFiles {...discards.held} room={room} column={null} /></div>
          </div>
        ) : null}
        <div
          ref={keptScroll}
          data-testid="git-column"
          className={cn("relative -ml-(--git-row-out) min-h-0 flex-1 @max-fold/page:-mr-3.5 @max-fold/page:pr-3.5 overflow-y-auto overscroll-contain pl-(--git-row-out) [scrollbar-width:none]", away, isAbortAsked && STEPS_BACK)}
        >
          <div className={LIST_END}>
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
                        inView={inView}
                        room={room}
                        floor={hasHeld ? HELD_LINE : 0}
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
                      inView={inView}
                      isActing={run !== null || discards.isActing}
                      room={room}
                      floor={hasHeld ? HELD_LINE : 0}
                      scrollRef={scrollRef}
                      onTick={onTick}
                      onOpen={openFile}
                      onRead={readRow}
                    />
                  )}
                </div>
                <HeldFiles {...discards.held} room={room} column={{ ref: scrollRef, foot: 0 }} />
              </>
            ) : null}
            {isClean ? (
              <p role="status" className="pt-3.5 pr-3 text-body text-[color:var(--color-text-secondary)]">{t(shown?.head === null ? "history.nothingYet" : "calm.clean")}</p>
            ) : null}
          </div>
          {lastCommit === null ? null : <LastCommit ref={lastRef} commit={lastCommit} room={room} onOpen={openLast} />}
          <div className={LIST_END}>
          </div>
        </div>
      </div>
      <div className={cn("flex min-w-0 flex-1 @max-fold/page:min-h-0", list.isShown && FOLDED_AWAY, isAbortAsked && STEPS_BACK)}>
        {files.length > 0 ? (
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
        ) : lastCommit !== null ? (
          <CommitPane vaultPath={vaultPath} hash={lastCommit.hash} changedMeanwhile={NONE_MEANWHILE} takesBack={false} onOpen={openLast} onEscape={() => lastRef.current?.focus({ preventScroll: true })} onGone={NO_HEARER} />
        ) : (
          <div className={EMPTY_PAGE} />
        )}
      </div>
    </section>
  );
}
