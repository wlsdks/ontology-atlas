import type { MouseEvent, ReactNode } from "react";
import { ChevronDown, ChevronRight, ChevronUp, TriangleAlert } from "lucide-react";
import { useFormatter, useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { Checkbox, IconButton } from "@/shared/ui";
import { GIT_LIST_GROUND, GIT_PAGE_GROUND } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { MiddleCutName } from "@/shared/ui/middle-cut-name/middle-cut-name";

import { hasLinesToChoose, type PaneFile } from "../../model/pane-file";
import { LineCounts } from "../files/LineCounts";
import type { RowWords } from "../files/use-row-words";
import { FolderBeside } from "./FolderBeside";
import { PaneSentence } from "./PaneSentence";

/** What is said of the file beside its folder: why it stays out, what happened to it, its kind and size. */
const BESIDE = "shrink-0 text-label text-[color:var(--color-text-secondary)]";

/** A press on the strip folds the file, but one on a control of it, or that ends a choice of its text. */
const isOnStrip = ({ target }: MouseEvent) => (target as Element).closest("button, input, label, a") === null && window.getSelection()?.isCollapsed !== false;

/**
 * Over a file's lines: its tick, name and whole folder, what its row says of it, and at the right edge how
 * many lines changed and its one press. Stays while they are read.
 */
export function FileHeading({ file, words, isAway, onToggle, tick, onRenew, press, place = null, children }: {
  file: PaneFile;
  words: RowWords;
  /** Its lines are folded away. */
  isAway: boolean;
  onToggle: () => void;
  /** `null` for a file that has no tick. */
  tick: { ticked: boolean; onTick: (path: string, on: boolean) => void } | null;
  /** Set while its lines are out of date. The sentence stays with the heading, wherever the reading is. */
  onRenew: ((path: string) => void) | null;
  /** At the right edge, after the line counts. */
  press?: ReactNode;
  /** Before the counts: which of the files it is and the way to its neighbours, shown while it is pinned at the top; its room stands always, so nothing moves for it. */
  place?: { at: number; of: number; isPinned: boolean; onStep: (by: 1 | -1) => void } | null;
  /** Said or asked of the file: it stays under the heading wherever the reading is. */
  children?: ReactNode;
}) {
  const t = useTranslations("atlasGit");
  const format = useFormatter();
  // These have a whole sentence under the heading, and no lines to count.
  const isRefused = file.row !== null && file.row.noTick !== null;
  const saysItBelow = isRefused || file.isSecret;
  return (
    <div className={cn("sticky top-0 z-1", GIT_PAGE_GROUND)}>
      {/* A larger place to press for the pointer; the keyboard has the press in it. */}
      <div onClick={(event) => (isOnStrip(event) ? onToggle() : undefined)} className={cn("flex h-9 cursor-pointer items-center gap-3 pr-[11px] pl-1 forced-colors:border-b", GIT_LIST_GROUND)}>
        <IconButton label={t(isAway ? "files.showFile" : "files.foldFile", { name: file.path })} size="sm" tone="secondary" hoverInk="strong" hoverSurface="lift" data-testid="git-file-fold" aria-expanded={!isAway} onClick={onToggle} className="-mr-2.5 size-6 shrink-0">
          <ChevronRight aria-hidden size={ICON_SIZE.sm} className={cn("transition-transform", !isAway && "rotate-90")} />
        </IconButton>
        {tick ? (
          <Checkbox
            tone="quiet"
            aria-label={t("files.tick", { name: file.path })}
            // The system's own hint: the shared one opens on focus, and would follow every step of the keyboard.
            title={file.row && hasLinesToChoose(file.row) ? t("files.wholeFile") : undefined}
            checked={tick.ticked}
            onChange={(event) => tick.onTick(file.path, event.target.checked)}
          />
        ) : file.row ? (
          <span aria-hidden className="flex w-4 shrink-0 justify-center text-[color:var(--color-status-warning)]">
            {file.change === "conflict" ? <TriangleAlert size={ICON_SIZE.md} /> : null}
          </span>
        ) : null}
        <h3 tabIndex={-1} data-file-heading="" className="-ml-2 flex min-w-0 flex-1 items-baseline gap-3 rounded-chip pl-2 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]">
          <MiddleCutName
            path={file.path}
            keepEnd={14}
            testId="git-pane-name"
            className="font-mono text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]"
          />
          {file.path.includes("/") ? (
            <FolderBeside path={file.path} beside={[words.reason, words.happened, words.instead?.words].join("|")} />
          ) : null}
          {words.reason && !saysItBelow ? <span className={BESIDE}>{words.reason}</span> : null}
          {words.happened ? <span className={BESIDE}>{words.happened}</span> : null}
          {words.instead !== null ? (
            <span title={words.instead.whole} className={cn(BESIDE, "flex min-w-0 items-baseline whitespace-pre tabular-nums", words.instead.whole && "max-w-1/2")}>
              {words.instead.words}
            </span>
          ) : null}
        </h3>
        {place ? (
          <span className={cn("flex shrink-0 items-center gap-1", !place.isPinned && "invisible")}>
            <span data-testid="git-file-step" className="mr-1.5 text-label text-[color:var(--color-text-tertiary)] tabular-nums">{format.number(place.at)} / {format.number(place.of)}</span>
            {([[-1, "previous", ChevronUp], [1, "next", ChevronDown]] as const).map(([by, name, Chevron]) => (
              <IconButton
                key={name}
                size="md"
                label={t(`files.${name}`)}
                data-focus={name}
                disabled={by === 1 ? place.at === place.of : place.at === 1}
                hoverInk="strong"
                hoverSurface="lift"
                onClick={() => place.onStep(by)}
              >
                <Chevron aria-hidden size={ICON_SIZE.md} />
              </IconButton>
            ))}
          </span>
        ) : null}
        {isRefused || words.instead !== null ? null : <LineCounts added={file.added} removed={file.removed} className="text-label" />}
        {press}
      </div>
      {onRenew ? (
        <PaneSentence warns press={{ label: t("files.again"), run: () => onRenew(file.path) }}>
          {t("files.changedSinceBody")}
        </PaneSentence>
      ) : null}
      {children}
    </div>
  );
}
