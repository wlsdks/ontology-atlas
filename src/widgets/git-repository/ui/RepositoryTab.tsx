import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFormatter, useTranslations } from "use-intl";

import { gitOpenInEditor, type GitChangedRow } from "@/shared/lib/git/repository/changes";
import { gitCommitAuthorName } from "@/shared/lib/git/repository/history";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { useKeptScroll } from "@/shared/lib/navigation/use-kept-scroll";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { useRevealFailure } from "@/shared/lib/failures/reveal-failure";
import { useToast } from "@/shared/ui";

import { begin, isLate, isTicked, keepListed, NO_TICKS, setTick, toggleAll, type Ticks } from "../model/ticks";
import { isStale } from "../model/file-lines";
import { fileOfRow, type PaneFile } from "../model/pane-file";
import { useFileLines } from "../model/use-file-lines";
import { usePastCommits } from "../model/use-past-commits";
import { useRepositoryChanges } from "../model/use-repository-changes";
import { CommitPlace } from "./CommitPlace";
import { FileList, type ListHandle } from "./files/FileList";
import { FilesHeading } from "./files/FilesHeading";
import { ListNotice } from "./files/ListNotice";
import { useRowWords } from "./files/use-row-words";
import { CommitList } from "./history/CommitList";
import { PastCommitsHeading } from "./history/PastCommitsHeading";
import { CommitPane } from "./pane/CommitPane";
import { LinesPane, type PaneHandle } from "./pane/LinesPane";

/** The past commits' heading at the foot of the files. */
const FLOOR = 44;
const DAY_MS = 86_400_000;

/** The whole repository: every changed file with its lines, the next commit, and all past ones. */
export function RepositoryTab({ vaultPath }: { vaultPath: string }) {
  const t = useTranslations("atlasGit");
  const format = useFormatter();
  const { read, refresh, overList } = useRepositoryChanges(vaultPath);
  const { shown, notice } = read;
  const rows = useMemo(() => shown?.rows ?? [], [shown]);

  const [ticks, setTicks] = useArrivalMemory<Ticks>(`${vaultPath}:git-ticks`, NO_TICKS);
  const [title, setTitle] = useArrivalMemory(`${vaultPath}:git-commit-title`, "", (words) => words.trim() !== "");
  /** Read inside a press: a row keeps one callback for its life. */
  const now = useRef({ rows, ticks });
  useEffect(() => {
    now.current = { rows, ticks };
  });
  useEffect(() => {
    // A failed read and one under a lock leave the rows as they were, so no choice is lost to them.
    if (shown) setTicks(keepListed(now.current.ticks, shown.rows));
  }, [shown, setTicks]);
  const onTick = useCallback((path: string, on: boolean) => setTicks(setTick(now.current.ticks, now.current.rows, path, on)), [setTicks]);
  const onTitle = (words: string) => {
    if (words !== "") setTicks(begin(ticks, rows));
    setTitle(words);
  };

  /** The files that did not go in when the person asked for only those; one ticked since stays in view. */
  const [leftOutOnly, setLeftOutOnly] = useState<ReadonlySet<string> | null>(null);
  const ticked = useMemo(() => rows.reduce((count, row) => count + (isTicked(ticks, row) ? 1 : 0), 0), [rows, ticks]);
  const listed = useMemo(
    () => (leftOutOnly ? rows.filter((row) => leftOutOnly.has(row.path) || !isTicked(ticks, row)) : rows),
    [rows, leftOutOnly, ticks],
  );
  const showLeftOutOnly = (only: boolean) => {
    setLeftOutOnly(only ? new Set(rows.filter((row) => !isTicked(ticks, row)).map((row) => row.path)) : null);
    scrollRef.current?.scrollTo({ top: 0 });
  };

  const [search, setSearch] = useState("");
  const past = usePastCommits(vaultPath, shown === null ? undefined : shown.head, search);
  const [ownName, setOwnName] = useState<string | null>(null);
  useEffect(() => {
    let isOver = false;
    gitCommitAuthorName(vaultPath).then(
      (name) => {
        if (!isOver) setOwnName(name);
      },
      (error: unknown) => reportWebviewError("unhandledrejection", error),
    );
    return () => {
      isOver = true;
    };
  }, [vaultPath, shown?.head]);
  const [opened, setOpened] = useArrivalMemory<string | null>(`${vaultPath}:git-opened-commit`, null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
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
  const onSearch = (text: string) => {
    if (search === "" && text !== "" && rows.length > 0) bringCommitsUp();
    setSearch(text);
  };

  const isClean = shown !== null && shown.total === 0;
  /** The commit beside the list; with nothing uncommitted the newest, until the person opens another. */
  const commitShown = opened ?? (isClean ? past.newest : null);

  const lines = useFileLines(vaultPath, null, read.shownAtMs);
  const files = useMemo(() => listed.map(fileOfRow), [listed]);
  const stalePaths = useMemo(() => new Set(files.filter((file) => isStale(file, lines.state)).map((file) => file.path)), [files, lines.state]);
  const [inView, setInView] = useArrivalMemory<string | null>(`${vaultPath}:git-in-view`, null);
  const filesRef = useRef<ListHandle | null>(null);
  const commitListRef = useRef<Pick<ListHandle, "focus"> | null>(null);
  const linesRef = useRef<PaneHandle | null>(null);
  /** The list follows the reading: a row out of sight is brought in, by a jump. */
  const readOn = useCallback(
    (path: string) => {
      setInView(path);
      filesRef.current?.show(path);
    },
    [setInView],
  );
  const openFile = useCallback(
    (path: string) => {
      setOpened(null);
      setInView(path);
      // Not there while a commit is open: it is then drawn with this file at its top.
      linesRef.current?.jump(path);
    },
    [setOpened, setInView],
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
  const wordsOfRow = useRowWords();
  const toast = useToast();
  const revealFailure = useRevealFailure();
  const openInEditor = (path: string) => void gitOpenInEditor(vaultPath, path).catch((error: unknown) => toast.show(revealFailure(error), "error"));
  const tickOf = (file: PaneFile) => (file.row === null || file.row.noTick ? null : { ticked: isTicked(ticks, file.row), onTick });
  // A stale file says so in a whole sentence under its heading, so the row's short one stays out.
  const wordsOf = ({ row }: PaneFile) => wordsOfRow(row!, { ticked: isTicked(ticks, row!), late: isLate(ticks, row!), stale: false });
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

  const heading = (
    <PastCommitsHeading
      search={search}
      onSearch={onSearch}
      press={isClean ? null : { isUp: areCommitsUp, onPress: () => (areCommitsUp ? scrollRef.current?.scrollTo({ top: 0 }) : bringCommitsUp()) }}
    />
  );
  const again = () => void refresh();
  return (
    <section
      data-testid="git-repository"
      data-folder={vaultPath}
      // The page's box, so the column starts under the bar's folder name at every width.
      className="flex min-h-0 flex-1 @max-[1036px]/git:[--git-code-gutter:var(--git-code-gutter-narrow)] [--git-edge:max(2.5rem,calc((100cqw-var(--page-max))/2+2.5rem))]"
    >
      <div className="flex w-[calc(var(--git-edge)+var(--git-list-w))] shrink-0 flex-col pl-(--git-edge) @max-[1036px]/git:w-[calc(var(--git-edge)+var(--git-list-w-narrow))] @min-[1636px]/git:w-[calc(var(--git-edge)+var(--git-list-w-wide))]">
        {shown && !isClean ? (
          <div className="shrink-0 pt-4 pr-7 @max-[1036px]/git:pr-5">
            <CommitPlace title={title} onTitle={onTitle} ticked={ticked} />
            <FilesHeading
              ticked={ticked}
              leftOut={rows.length - ticked}
              isLeftOutOnly={leftOutOnly !== null}
              onToggleAll={() => setTicks(toggleAll(ticks, rows))}
              onLeftOutOnly={showLeftOutOnly}
            />
          </div>
        ) : isClean ? (
          <div className="mt-3 mr-7 flex h-10 shrink-0 items-center gap-2 border-b border-[color:var(--color-divider)] pb-1 @max-[1036px]/git:mr-5">
            {heading}
          </div>
        ) : null}
        <div
          ref={keptScroll}
          data-testid="git-column"
          onScroll={(event) => setCommitsUp(event.currentTarget.scrollTop >= commitsTop() - 1)}
          className="relative -ml-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-7 pl-3 [scrollbar-width:none] @max-[1036px]/git:pr-5"
        >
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
          {unsettled.some(hasMarks) ? <ListNotice>{t("files.conflictNoAct")}</ListNotice> : null}
          {unsettled.some((row) => !hasMarks(row)) ? <ListNotice>{t("files.conflictNoActTerminal")}</ListNotice> : null}
          {shown && !isClean ? (
            <>
              <div onPointerEnter={() => overList(true)} onPointerLeave={() => overList(false)}>
                <FileList
                  ref={filesRef}
                  rows={listed}
                  ticks={ticks}
                  stalePaths={stalePaths}
                  inView={commitShown === null ? inView : null}
                  room={room}
                  floor={FLOOR}
                  scrollRef={scrollRef}
                  onTick={onTick}
                  onOpen={openFile}
                  onRead={readFile}
                />
              </div>
              <div className="sticky bottom-0 z-1 mt-5 flex h-11 items-center gap-2 border-t border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)]">
                {heading}
              </div>
            </>
          ) : null}
          {past.failed ? <ListNotice live onAgain={past.retry}>{t("stale.commits")}</ListNotice> : null}
          {past.shown && past.shown.commits.length === 0 ? (
            <p role="status" className="pt-5 pr-3 text-body text-[color:var(--color-text-secondary)]">
              {past.shown.query === null
                ? t("history.noCommits", { count: shown?.total ?? 0 })
                : t("history.noMatch", { query: past.shown.query })}
            </p>
          ) : null}
          <div ref={commitsRef} className="pb-4">
            {past.shown && past.shown.commits.length > 0 ? (
              <CommitList
                ref={commitListRef}
                past={past.shown}
                ownName={ownName}
                opened={commitShown}
                room={room}
                scrollRef={scrollRef}
                onOpen={setOpened}
                onNearEnd={past.readMore}
                onEscape={() => {
                  if (rows.length > 0) setOpened(null);
                }}
              />
            ) : null}
          </div>
        </div>
      </div>
      {commitShown !== null ? (
        <CommitPane
          vaultPath={vaultPath}
          hash={commitShown}
          onEscape={() => commitListRef.current?.focus(commitShown)}
          onGone={() => setOpened(null)}
        />
      ) : files.length > 0 ? (
        <LinesPane
          ref={linesRef}
          label={t("files.title")}
          files={files}
          lines={lines}
          startAt={inView}
          tickOf={tickOf}
          wordsOf={wordsOf}
          onInView={readOn}
          onEditor={openInEditor}
          onEscape={() => {
            if (inView !== null) filesRef.current?.focus(inView);
          }}
        />
      ) : (
        <div className="min-w-0 flex-1 border-l border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]" />
      )}
    </section>
  );
}
