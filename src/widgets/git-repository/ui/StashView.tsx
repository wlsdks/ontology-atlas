import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { gitRepositoryCommit, type GitRepositoryCommit } from "@/shared/lib/git/repository/history";
import { FOLDED_AWAY, useFoldedList } from "@/shared/lib/navigation/use-folded-list";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { RowButton } from "@/shared/ui";
import { PageListButton } from "@/shared/ui/layout/page-list-button";
import { PAGE_GROUND } from "@/shared/ui/page-ground";
import { GIT_LIST_COLUMN } from "@/shared/ui/tokens/git-frame";

import { nameOf } from "../lib/file-names";
import { folderBesideName, groupByFolder } from "../lib/folder-groups";
import { fileItems } from "../lib/list-items";
import { fileOfCommit, type PaneFile } from "../model/pane-file";
import { useFileLines } from "../model/use-file-lines";
import { FileName } from "./files/FileName";
import { LineCounts } from "./files/LineCounts";
import { ListNotice } from "./files/ListNotice";
import { useFileRows, type ListHandle } from "./files/use-file-rows";
import { NO_WORDS, type RowWords } from "./files/use-row-words";
import { ListHeading, ListLine } from "./ListLine";
import { LinesPane, type PaneHandle } from "./pane/LinesPane";
import { EMPTY_PAGE, LIST_AND_PAGE, LIST_END } from "./section-class";
import { useWidth } from "./use-width";

const NO_FILES: readonly PaneFile[] = [];

/** What of a file's change its row and its heading say. */
function useHappened() {
  const t = useTranslations("atlasGit");
  const words = { added: t("docReaderFileNew"), deleted: t("docReaderFileDeleted"), renamed: t("docReaderFileRenamed"), modified: null, conflict: null };
  return (file: PaneFile) => words[file.change];
}

/** One stash: its files, and their lines against the commit it was made on. */
export function StashView({ vaultPath, hash, head, listSeat }: {
  vaultPath: string;
  hash: string;
  head: (files: readonly PaneFile[] | null) => ReactNode;
  listSeat: HTMLElement | null;
}) {
  const t = useTranslations("atlasGit");
  const [stash, setStash] = useState<GitRepositoryCommit | null>(null);
  const [hasFailed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let isOver = false;
    gitRepositoryCommit(vaultPath, hash).then(
      (answer) => {
        if (isOver) return;
        setFailed(false);
        setStash(answer);
      },
      (error: unknown) => {
        if (isOver) return;
        reportWebviewError("unhandledrejection", error);
        setFailed(true);
      },
    );
    return () => {
      isOver = true;
    };
  }, [vaultPath, hash, tries]);

  const files = useMemo(() => stash?.paths.map(fileOfCommit) ?? NO_FILES, [stash]);
  const lines = useFileLines(vaultPath, hash, 0);
  const [inView, setInView] = useState<string | null>(null);
  const shownInView = inView ?? files[0]?.path ?? null;
  const filesRef = useRef<ListHandle | null>(null);
  const linesRef = useRef<PaneHandle | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const happened = useHappened();
  const wordsOf = (file: PaneFile): RowWords => ({ ...NO_WORDS, happened: happened(file) });

  const list = useFoldedList(files.length > 0, "[data-row-index]");
  const listId = useId();
  const { showList, showContent } = list;
  return (
    <section data-testid="git-stash" className={LIST_AND_PAGE}>
      {listSeat ? createPortal(<PageListButton list={list} controls={listId} name="files" count={stash ? files.length : null} />, listSeat) : null}
      <div
        id={listId}
        onClickCapture={list.onClickCapture}
        className={cn(GIT_LIST_COLUMN, list.isShown ? "@max-fold/page:min-h-0 @max-fold/page:flex-1 @max-fold/page:pr-(--git-edge)" : FOLDED_AWAY)}
      >
        {head(stash ? files : null)}
        <div ref={scrollRef} className="relative -ml-4 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4 pl-4 [scrollbar-width:none]">
          <div className={LIST_END}>
            {hasFailed ? <ListNotice live onAgain={() => setTries(tries + 1)}>{t("stale.commits")}</ListNotice> : null}
            <StashFiles
              ref={filesRef}
              files={files}
              inView={shownInView}
              scrollRef={scrollRef}
              happened={happened}
              onOpen={(path) => linesRef.current?.jump(path)}
              onRead={(path) => {
                showContent();
                linesRef.current?.focusHeading(path);
              }}
            />
          </div>
        </div>
      </div>
      <div className={cn("flex min-w-0 flex-1 @max-fold/page:min-h-0", list.isShown && FOLDED_AWAY)}>
        {files.length === 0 ? (
          <div className={EMPTY_PAGE} />
        ) : (
          <LinesPane
            ref={linesRef}
            vaultPath={vaultPath}
            commit={hash}
            label={stash?.subject ?? ""}
            files={files}
            lines={lines}
            startAt={null}
            tickOf={() => null}
            wordsOf={wordsOf}
            onInView={(path) => {
              setInView(path);
              filesRef.current?.show(path);
            }}
            onEditor={() => {}}
            onEscape={() => {
              showList();
              if (shownInView !== null) filesRef.current?.focus(shownInView);
            }}
          />
        )}
      </div>
    </section>
  );
}

/** The files to read, without a tick: a stash comes back whole. */
function StashFiles({ ref, files, inView, scrollRef, happened, onOpen, onRead }: {
  ref: RefObject<ListHandle | null>;
  files: readonly PaneFile[];
  inView: string | null;
  scrollRef: RefObject<HTMLElement | null>;
  happened: (file: PaneFile) => string | null;
  onOpen: (path: string) => void;
  onRead: (path: string) => void;
}) {
  const t = useTranslations("atlasGit");
  const { items, headings, times } = useMemo(() => {
    const groups = groupByFolder(files.map(({ path, change }) => ({ path, change, document: null })));
    const over: (string | null)[] = [];
    for (const { heading, start, end } of groups) for (let index = start; index < end; index += 1) over[index] = heading;
    const named = new Map<string, number>();
    for (const { path } of files) named.set(nameOf(path), (named.get(nameOf(path)) ?? 0) + 1);
    return { items: fileItems(groups, (index) => files[index]!.path), headings: over, times: named };
  }, [files]);
  const paths = useMemo(() => files.map((file) => file.path), [files]);
  const room = useWidth(scrollRef);
  const { listRef, height, drawn, onKey, onFocus, onBlur, tabIndexOf, open, read } = useFileRows({ ref, paths, items, scrollRef, floor: 0, onOpen, onRead });
  return (
    <ul ref={listRef} aria-label={t("history.fileCount", { count: files.length })} data-testid="git-stash-files" onKeyDown={onKey} onBlur={onBlur} className="relative transition-none" style={{ height }}>
      {drawn.map(({ item, key, top }) => {
        if (item.kind === "heading") return <ListHeading key={key} top={top} height={item.height} text={item.text} className="font-mono" />;
        if (item.kind !== "row") return null;
        const file = files[item.index]!;
        const isInView = file.path === inView;
        const words = happened(file);
        return (
          <ListLine key={key} top={top} height={item.height} data-path={file.path} className={cn("items-center", isInView ? cn(PAGE_GROUND, "-right-5 -left-3 rounded-l-chip") : "-inset-x-3 rounded-chip hover:bg-[color:var(--color-overlay-1)]")}>
            <RowButton
              size="sm"
              data-row-index={item.index}
              tabIndex={tabIndexOf(item.index)}
              aria-current={isInView ? "true" : undefined}
              onFocus={() => onFocus(item.index)}
              onClick={() => open(item.index)}
              onKeyDown={(event) => {
                if (isImeComposing(event) || event.key !== "Enter") return;
                event.preventDefault();
                read(item.index);
              }}
              className={cn("h-7 min-w-0 flex-1 gap-4 py-0 pl-3", isInView ? "pr-5" : "pr-3")}
            >
              <FileName path={file.path} folder={folderBesideName(file.path, headings[item.index] ?? null)} documentName={null} isNameUnique={times.get(nameOf(file.path)) === 1} isStrong room={room} reason={null} shortReason={null} />
              <span className="flex shrink-0 items-baseline gap-4">
                {words === null ? null : <span className="text-label text-[color:var(--color-text-tertiary)]">{words}</span>}
                <LineCounts added={file.added} removed={file.removed} className="text-label" />
              </span>
            </RowButton>
          </ListLine>
        );
      })}
    </ul>
  );
}
