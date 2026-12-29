import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Search } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { useRovingRows } from "@/shared/lib/list-rows/use-roving-rows";
import { IconButton, RowButton } from "@/shared/ui";
import { Input } from "@/shared/ui/fields/input";
import { MiddleCutName } from "@/shared/ui/middle-cut-name/middle-cut-name";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { fileTree, filesInOrder, foldersOver, treeRows, type TreeFolder, type TreeRow } from "../../lib/file-tree";
import type { ListItem } from "../../lib/list-items";
import { LineCounts } from "../files/LineCounts";
import { ListLine } from "../ListLine";
import { useListWindow } from "../use-list-window";
import type { FilesFolding } from "./LinesPane";

/** More files than this start with only the folders of the one being read open. */
const ALL_OPEN_UP_TO = 40;
/** More files than this are looked for by name. */
const SEEN_AT_A_LOOK = 12;
const STEP_IN_REM = 0.875;
const ROW_HEIGHT = 28;

const keyOf = (row: TreeRow) => (row.kind === "folder" ? `${row.folder.path}/` : row.file.path);

/**
 * The files of an opened commit under their folders, beside their lines. The one being read is marked, and
 * the folders over it are open. In a page too narrow for both it is one line that opens over the lines.
 */
export function CommitFiles({ tree, inView, isBeside, folding, onFile }: {
  tree: TreeFolder;
  inView: string | null;
  isBeside: boolean;
  folding: FilesFolding;
  onFile: (path: string) => void;
}) {
  const t = useTranslations("atlasGit");
  const listId = useId();
  const [isOpenAbove, setOpenAbove] = useState(false);
  const [text, setText] = useState("");
  const looked = text.trim().toLowerCase();
  const all = useMemo(() => filesInOrder(tree), [tree]);
  const shownTree = useMemo(() => (looked === "" ? tree : fileTree(all.filter((file) => file.path.toLowerCase().includes(looked)))), [tree, all, looked]);
  const total = useMemo(() => all.reduce((sum, file) => ({ added: sum.added + (file.added ?? 0), removed: sum.removed + (file.removed ?? 0) }), { added: 0, removed: 0 }), [all]);

  /** What a person opened or closed, and what the reading opened: that stays open, so no row above the reading goes. */
  const [folders, setFolders] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [read, setRead] = useState<string | null>(null);
  if (inView !== null && read !== inView) {
    setRead(inView);
    const closed = foldersOver(tree, inView).filter((path) => !folders.has(path));
    if (closed.length > 0) setFolders(new Map([...folders, ...closed.map((path) => [path, true] as const)]));
  }
  const isOpen = useCallback((path: string) => looked !== "" || (folders.get(path) ?? all.length <= ALL_OPEN_UP_TO), [looked, folders, all.length]);
  const rows = useMemo(() => treeRows(shownTree, isOpen), [shownTree, isOpen]);
  const items = useMemo(() => rows.map((row, index): ListItem => ({ kind: "row", key: keyOf(row), height: ROW_HEIGHT, index })), [rows]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const { listRef, height, drawn, rendered, showItem } = useListWindow(items, scrollRef, focused);
  const { onKeyDown, onRowFocus, tabIndexOf } = useRovingRows({ count: rows.length, listRef, scrollToRow: showItem, rendered });
  const current = rows.findIndex((row) => row.kind === "file" && row.file.path === inView);
  useEffect(() => {
    if (current !== -1) showItem(current);
  }, [current, showItem, isOpenAbove, isBeside]);

  const setFolder = (path: string, open: boolean) => setFolders(new Map(folders).set(path, open));
  const press = (row: TreeRow) => {
    if (row.kind === "folder") {
      setFolder(row.folder.path, !row.isOpen);
      return;
    }
    setOpenAbove(false);
    onFile(row.file.path);
  };
  const onFold = (event: KeyboardEvent<HTMLElement>) => {
    const row = rows[Number((event.target as Element).closest<HTMLElement>("[data-row-index]")?.dataset.rowIndex ?? -1)];
    if (row?.kind !== "folder" || (event.key !== "ArrowRight" && event.key !== "ArrowLeft")) return;
    const isWanted = event.key === "ArrowRight";
    if (row.isOpen !== isWanted) setFolder(row.folder.path, isWanted);
  };

  const words = (
    <>
      <span className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t("history.fileCount", { count: all.length })}</span>
      <LineCounts added={total.added} removed={total.removed} className="ml-auto text-label" />
    </>
  );
  const isListed = isBeside || isOpenAbove;
  const Fold = folding.isAllAway ? ChevronsUpDown : ChevronsDownUp;
  const foldAll = (
    <IconButton label={t(folding.isAllAway ? "files.unfoldAll" : "files.foldAll")} size="sm" tone="secondary" hoverInk="strong" hoverSurface="lift" data-testid="git-files-fold" onClick={folding.onAll} className="size-7 shrink-0">
      <Fold aria-hidden size={ICON_SIZE.md} />
    </IconButton>
  );
  return (
    <div data-testid="git-commit-files" className={cn("flex min-h-0 flex-col", isBeside ? "h-full" : "py-1")}>
      {isBeside ? (
        <h3 className="mt-1 flex h-8 shrink-0 items-center gap-3 pr-3 pl-5 text-body">{words}{foldAll}</h3>
      ) : (
        <div className="mx-3 flex shrink-0 items-center gap-1 @max-fold/page:mx-[calc(var(--git-edge)-0.5rem)]">
          <RowButton size="sm" aria-expanded={isOpenAbove} aria-controls={listId} onClick={() => setOpenAbove(!isOpenAbove)} hoverSurface="lift" className="w-auto min-w-0 flex-1 px-2 text-body">
            {words}
            <ChevronDown aria-hidden size={ICON_SIZE.sm} className={cn("transition-transform", isOpenAbove && "-rotate-180")} />
          </RowButton>
          {foldAll}
        </div>
      )}
      {isListed && all.length > SEEN_AT_A_LOOK ? (
        <div className="relative mt-1.5 mr-3 mb-2 ml-5 shrink-0">
          <Search aria-hidden size={ICON_SIZE.md} className="pointer-events-none absolute top-1/2 left-2.5 z-1 -translate-y-1/2 text-[color:var(--color-text-tertiary)]" />
          <Input
            type="search"
            size="md"
            aria-label={t("files.find")}
            placeholder={t("files.find")}
            data-testid="git-commit-files-find"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              const first = filesInOrder(shownTree)[0];
              if (event.key === "Enter" && !isImeComposing(event) && looked !== "" && first) press({ kind: "file", file: first, depth: 0 });
              // The page's own Escape leaves the lines; here it clears what was typed.
              if (event.key !== "Escape" || text === "") return;
              event.stopPropagation();
              setText("");
            }}
            className="[&_input]:bg-[color:var(--color-canvas)] [&_input]:pl-8 [&_input:placeholder-shown::-webkit-search-cancel-button]:hidden"
          />
        </div>
      ) : null}
      <div ref={scrollRef} id={listId} hidden={!isListed} className={cn("relative min-h-0 overflow-y-auto overscroll-auto px-2 pb-3 [scrollbar-width:thin]", isBeside ? "flex-1" : "max-h-80 @max-fold/page:px-(--git-edge)")}>
        {rows.length === 0 ? <p role="status" className="px-3 pt-1 text-body text-[color:var(--color-text-tertiary)]">{t("files.noMatch")}</p> : null}
        <ul
          ref={listRef}
          aria-label={t("history.fileCount", { count: all.length })}
          onKeyDown={(event) => {
            onKeyDown(event);
            onFold(event);
          }}
          onBlur={() => setFocused(null)}
          className="relative transition-none"
          style={{ height }}
        >
          {drawn.map(({ item, key, top }) => {
            if (item.kind !== "row") return null;
            const row = rows[item.index]!;
            const isRead = item.index === current;
            const Chevron = row.kind === "folder" && row.isOpen ? ChevronDown : ChevronRight;
            return (
              <ListLine key={key} top={top} height={item.height}>
                <RowButton
                  size="sm"
                  data-row-index={item.index}
                  data-testid={row.kind === "folder" ? "git-commit-folder" : "git-commit-file"}
                  tabIndex={tabIndexOf(item.index)}
                  aria-expanded={row.kind === "folder" ? row.isOpen : undefined}
                  aria-current={isRead ? "true" : undefined}
                  title={row.kind === "folder" ? row.folder.path : row.file.path}
                  onFocus={() => {
                    setFocused(item.index);
                    onRowFocus(item.index);
                  }}
                  onClick={() => press(row)}
                  className={cn("h-7 min-w-0 gap-1.5 py-0 pr-3 font-mono text-label", isRead ? "bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)]" : "text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-overlay-2)]")}
                  style={{ paddingLeft: `${0.75 + row.depth * STEP_IN_REM}rem` }}
                >
                  {row.kind === "folder" ? (
                    <>
                      <Chevron aria-hidden size={ICON_SIZE.sm} className="shrink-0 text-[color:var(--color-text-tertiary)]" />
                      <span className="min-w-0 flex-1 truncate">{row.folder.name}</span>
                      <span className="shrink-0 font-sans text-[color:var(--color-text-tertiary)] tabular-nums">{row.folder.count}</span>
                    </>
                  ) : (
                    <>
                      <span className="flex min-w-0 flex-1 pl-0.5">
                        <MiddleCutName path={row.file.path} keepEnd={10} testId="git-commit-file-name" className={cn(row.file.change === "deleted" && "line-through decoration-[color:var(--color-text-quaternary)]")} />
                      </span>
                      <LineCounts added={row.file.added} removed={row.file.removed} />
                    </>
                  )}
                </RowButton>
              </ListLine>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
