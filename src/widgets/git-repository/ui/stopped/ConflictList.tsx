import { useMemo, type Ref, type RefObject } from "react";
import { Check, TriangleAlert } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import type { GitConflict } from "@/shared/lib/git/repository/merge";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { RowButton } from "@/shared/ui";
import { GIT_ROW_OPEN } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { nameOf } from "../../lib/file-names";
import { ROW_HEIGHT, type ListItem } from "../../lib/list-items";
import { conflictWord } from "../../model/conflicts";
import { FileName } from "../files/FileName";
import { useFileRows, type ListHandle } from "../files/use-file-rows";
import { ListLine } from "../ListLine";

/** The files in conflict, each with what is left to do or what was chosen. */
export function ConflictList({ ref, files, inView, room, floor, scrollRef, onOpen, onRead }: {
  ref?: Ref<ListHandle>;
  files: readonly GitConflict[];
  inView: string | null;
  room: number;
  floor: number;
  scrollRef: RefObject<HTMLElement | null>;
  onOpen: (path: string) => void;
  onRead: (path: string) => void;
}) {
  const t = useTranslations("atlasGit");
  const paths = useMemo(() => files.map((file) => file.path), [files]);
  const items = useMemo(() => files.map(({ path }, index): ListItem => ({ kind: "row", key: path, height: ROW_HEIGHT, index })), [files]);
  const timesNamed = useMemo(() => {
    const times = new Map<string, number>();
    for (const { path } of files) times.set(nameOf(path), (times.get(nameOf(path)) ?? 0) + 1);
    return times;
  }, [files]);
  const { listRef, height, drawn, onKey, onFocus, onBlur, tabIndexOf, open, read } = useFileRows({ ref, paths, items, scrollRef, floor, onOpen, onRead });
  return (
    <ul
      ref={listRef}
      aria-label={t("merge.conflicts", { count: files.length })}
      data-testid="git-conflicts"
      onKeyDown={onKey}
      onBlur={onBlur}
      className="relative mt-2.5 transition-none"
      style={{ height }}
    >
      {drawn.map(({ item, key, top }) => {
        const file = item.kind === "row" ? files[item.index] : undefined;
        if (!file || item.kind !== "row") return null;
        const word = conflictWord(file);
        const isInView = file.path === inView;
        const isSettled = file.settled !== null;
        const isNameUnique = timesNamed.get(nameOf(file.path)) === 1;
        const Mark = isSettled ? Check : TriangleAlert;
        return (
          <ListLine
            key={key}
            top={top}
            height={item.height}
            aria-setsize={files.length}
            aria-posinset={item.index + 1}
            data-testid="git-conflict-row"
            data-path={file.path}
            data-settled={file.settled ?? undefined}
            className={cn(
              "-right-3.5 -left-(--git-row-out) items-center",
              isInView ? GIT_ROW_OPEN : "rounded-card hover:bg-[color:var(--color-overlay-1)]",
            )}
          >
            <span aria-hidden className="flex w-[calc(var(--git-row-out)+--spacing(6.5))] shrink-0 pl-(--git-row-out)">
              <span className={cn("flex w-4 justify-center", isSettled ? "text-[color:var(--color-status-success)]" : "text-[color:var(--color-status-warning)]")}>
                <Mark size={ICON_SIZE.md} />
              </span>
            </span>
            <RowButton
              size="sm"
              data-row-index={item.index}
              tabIndex={tabIndexOf(item.index)}
              aria-current={isInView ? "true" : undefined}
              onFocus={() => onFocus(item.index)}
              onClick={() => open(item.index)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || isImeComposing(event)) return;
                read(item.index);
                event.preventDefault();
              }}
              className="h-7 min-w-0 flex-1 gap-4 py-0 pr-3.5 pl-0"
            >
              <FileName path={file.path} folder={isNameUnique ? "" : file.path.slice(0, Math.max(0, file.path.lastIndexOf("/")))} documentName={null} isNameUnique={isNameUnique} isStrong room={room} reason={null} shortReason={null} />
              {word ? <span className="shrink-0 text-label text-[color:var(--color-text-secondary)]">{t(`merge.${word}`, { count: file.places })}</span> : null}
            </RowButton>
          </ListLine>
        );
      })}
    </ul>
  );
}
