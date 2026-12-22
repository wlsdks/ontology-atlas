import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { Checkbox } from "@/shared/ui";
import { MiddleCutName } from "@/shared/ui/middle-cut-name/middle-cut-name";

import type { PaneFile } from "../../model/pane-file";
import { LineCounts } from "../files/LineCounts";
import type { RowWords } from "../files/use-row-words";
import { PaneSentence } from "./PaneSentence";

/** Over a file's lines: its tick, name and whole folder, and what its row says of it. Stays while they are read. */
export function FileHeading({ file, words, tick, onRenew }: {
  file: PaneFile;
  words: RowWords;
  /** `null` for a file that has no tick. */
  tick: { ticked: boolean; onTick: (path: string, on: boolean) => void } | null;
  /** Set while its lines are out of date. The sentence stays with the heading, wherever the reading is. */
  onRenew: ((path: string) => void) | null;
}) {
  const t = useTranslations("atlasGit");
  // These have a whole sentence under the heading, and no lines to count.
  const isRefused = file.row !== null && file.row.noTick !== null;
  const saysItBelow = isRefused || file.isSecret;
  const folder = file.path.includes("/") ? file.path.slice(0, file.path.lastIndexOf("/")) : "";
  return (
    <div className="sticky top-0 z-1 bg-[color:var(--color-panel)]">
      <div className="flex h-14 items-center gap-3 pr-(--git-edge) pl-6">
        {tick ? (
          <Checkbox
            aria-label={t("files.tick", { name: file.path })}
            checked={tick.ticked}
            onChange={(event) => tick.onTick(file.path, event.target.checked)}
          />
        ) : file.row ? (
          <span aria-hidden className="w-4 shrink-0" />
        ) : null}
        <h3 tabIndex={-1} data-file-heading="" className="flex min-w-0 flex-1 items-baseline gap-3 rounded-chip focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]">
          <MiddleCutName
            path={file.path}
            keepEnd={14}
            testId="git-pane-name"
            className="font-mono text-title leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] @max-[1036px]/git:text-body-lg"
          />
          {/* Takes what the name leaves, so a long folder never cuts the name. */}
          {folder ? (
            <span title={folder} className="max-w-max min-w-0 grow basis-0 truncate font-mono text-label text-[color:var(--color-text-tertiary)]">
              {folder}
            </span>
          ) : null}
          {words.reason && !saysItBelow ? <span className="shrink-0 text-label text-[color:var(--color-text-secondary)]">{words.reason}</span> : null}
        </h3>
        {words.happened ? <span className="shrink-0 text-label text-[color:var(--color-text-tertiary)]">{words.happened}</span> : null}
        {words.instead !== null ? (
          <span title={words.instead.whole} className={cn("flex min-w-0 shrink-0 items-baseline text-body whitespace-pre text-[color:var(--color-text-tertiary)] tabular-nums", words.instead.whole && "max-w-1/2")}>
            {words.instead.words}
          </span>
        ) : isRefused ? null : (
          <LineCounts added={file.added} removed={file.removed} className="text-body" />
        )}
      </div>
      {onRenew ? (
        <PaneSentence warns press={{ label: t("files.again"), run: () => onRenew(file.path) }}>
          {t("files.changedSinceBody")}
        </PaneSentence>
      ) : null}
    </div>
  );
}
