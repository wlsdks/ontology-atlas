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
import { gitListColumn } from "@/shared/ui/surfaces/git-list-column";
import { GIT_ROW_OPEN } from "@/shared/ui/tokens/git-frame";

import { foldersBeside, nameOf } from "../lib/file-names";
import { fileItems } from "../lib/list-items";
import { fileOfCommit, type PaneFile } from "../model/pane-file";
import { useFileLines } from "../model/use-file-lines";
import { FileName } from "./files/FileName";
import { LineCounts } from "./files/LineCounts";
import { ListNotice } from "./files/ListNotice";
import { useFileRows, type ListHandle } from "./files/use-file-rows";
import { NO_WORDS, type RowWords } from "./files/use-row-words";
import { ListLine } from "./ListLine";
import { useIsSideFolded } from "./PlacesOver";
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
export function StashView({ vaultPath, hash, head, result, listSeat }: {
  vaultPath: string;
  hash: string;
  head: (files: readonly PaneFile[] | null) => ReactNode;
  /** What the last act came to, when the head says it. */
  result: object | null;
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

  const list = useFoldedList(files.length > 0, "[data-row-index]", { result });
  const listId = useId();
  const { showList, showContent } = list;
  const isSideFolded = useIsSideFolded();
  return (
    <section data-testid="git-stash" className={LIST_AND_PAGE}>
      {listSeat ? createPortal(<PageListButton list={list} controls={listId} name="files" count={stash ? files.length : null} />, listSeat) : null}
      <div
        id={listId}
        onClickCapture={list.onClickCapture}
        className={cn(gitListColumn(isSideFolded), list.isShown ? "@max-fold/page:min-h-0 @max-fold/page:flex-1 @max-fold/page:pr-[calc(var(--git-edge)-var(--area-gap))]" : FOLDED_AWAY)}
      >
        {head(stash ? files : null)}
        <div ref={scrollRef} className="relative -ml-(--git-row-out) min-h-0 flex-1 @max-fold/page:-mr-3.5 @max-fold/page:pr-3.5 overflow-y-auto overscroll-contain pb-4 pl-(--git-row-out) [scrollbar-width:none]">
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
  const paths = useMemo(() => files.map((file) => file.path), [files]);
  const items = useMemo(() => fileItems(paths), [paths]);
  const folders = useMemo(() => foldersBeside(paths), [paths]);
  const times = useMemo(() => {
    const named = new Map<string, number>();
    for (const path of paths) named.set(nameOf(path), (named.get(nameOf(path)) ?? 0) + 1);
    return named;
  }, [paths]);
  const room = useWidth(scrollRef);
  const { listRef, height, drawn, onKey, onFocus, onBlur, tabIndexOf, open, read } = useFileRows({ ref, paths, items, scrollRef, floor: 0, onOpen, onRead });
  return (
    <ul ref={listRef} aria-label={t("history.fileCount", { count: files.length })} data-testid="git-stash-files" onKeyDown={onKey} onBlur={onBlur} className="relative transition-none" style={{ height }}>
      {drawn.map(({ item, key, top }) => {
        if (item.kind !== "row") return null;
        const file = files[item.index]!;
        const isInView = file.path === inView;
        const words = happened(file);
        return (
          <ListLine key={key} top={top} height={item.height} data-path={file.path} className={cn("-right-3.5 -left-(--git-row-out) items-center", isInView ? GIT_ROW_OPEN : "rounded-card hover:bg-[color:var(--color-overlay-1)]")}>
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
              className="h-8 min-h-0 min-w-0 flex-1 gap-4 py-0 pl-(--git-row-out) pr-3.5"
            >
              <FileName path={file.path} folder={folders.get(file.path) ?? ""} documentName={null} isNameUnique={times.get(nameOf(file.path)) === 1} isStrong room={room} reason={null} shortReason={null} />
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
