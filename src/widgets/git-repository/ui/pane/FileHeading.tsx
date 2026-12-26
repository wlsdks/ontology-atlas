import type { ReactNode } from "react";
import { TriangleAlert } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { Checkbox } from "@/shared/ui";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { MiddleCutName } from "@/shared/ui/middle-cut-name/middle-cut-name";

import { hasLinesToChoose, type PaneFile } from "../../model/pane-file";
import { LineCounts } from "../files/LineCounts";
import type { RowWords } from "../files/use-row-words";
import { FolderBeside } from "./FolderBeside";
import { PaneSentence } from "./PaneSentence";

/** What is said of the file beside its folder: why it stays out, what happened to it, its kind and size. */
const BESIDE = "shrink-0 text-label text-[color:var(--color-text-secondary)]";

/**
 * Over a file's lines: its tick, name and whole folder, what its row says of it, and at the right edge how
 * many lines changed and its one press. Stays while they are read.
 */
export function FileHeading({ file, words, tick, onRenew, press, children }: {
  file: PaneFile;
  words: RowWords;
  /** `null` for a file that has no tick. */
  tick: { ticked: boolean; onTick: (path: string, on: boolean) => void } | null;
  /** Set while its lines are out of date. The sentence stays with the heading, wherever the reading is. */
  onRenew: ((path: string) => void) | null;
  /** At the right edge, after the line counts. */
  press?: ReactNode;
  /** Said or asked of the file: it stays under the heading wherever the reading is. */
  children?: ReactNode;
}) {
  const t = useTranslations("atlasGit");
  // These have a whole sentence under the heading, and no lines to count.
  const isRefused = file.row !== null && file.row.noTick !== null;
  const saysItBelow = isRefused || file.isSecret;
  return (
    <div className="sticky top-0 z-1 bg-[color:var(--color-panel)]">
      <div className="flex h-14 items-center gap-3 pr-(--git-edge) pl-6 @max-fold/page:pl-(--git-edge)">
        {tick ? (
          <Checkbox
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
        <h3 tabIndex={-1} data-file-heading="" className="flex min-w-0 flex-1 items-baseline gap-3 rounded-chip focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]">
          <MiddleCutName
            path={file.path}
            keepEnd={14}
            testId="git-pane-name"
            className="font-mono text-title leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] @max-[1036px]/git:text-body-lg"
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
        {isRefused || words.instead !== null ? null : <LineCounts added={file.added} removed={file.removed} className="text-body" />}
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
