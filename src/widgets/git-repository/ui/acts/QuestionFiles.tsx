import { useLayoutEffect, useRef, useState, type FocusEvent } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { RowButton } from "@/shared/ui";
import { MiddleCutName } from "@/shared/ui/middle-cut-name/middle-cut-name";

import { folderOf } from "../../lib/file-names";
import type { AskedFile } from "../../model/branch-acts";
import { LineCounts } from "../files/LineCounts";

/** A longer name is cut in its middle, before its last 17 letters; `LOOK.name` holds the same figures. */
const WHOLE_NAME = 44;
const KEPT_NAME_END = 17;

const LOOK = {
  /** Eight and a half rows, so a list that goes on is seen to. */
  list: "-mx-2 mt-1 max-h-[238px] overflow-y-auto overscroll-contain rounded-chip focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-accent)]",
  row: "flex h-7 w-full items-center gap-3 px-2 py-0 font-mono text-code leading-code font-normal",
  press: "min-h-0 rounded-chip hover:bg-[color:var(--color-overlay-2)]",
  /** The cut half ends on a whole character, or a blank stands between its ellipsis and the kept end. */
  name: "max-w-[calc(44ch+0.5px)] shrink-0 [&>span:first-child:not(:last-child)]:max-w-[calc(27ch+0.5px)] text-[color:var(--color-text-primary)]",
  /** Right to left, so that it is cut at its front. */
  folder: "min-w-0 flex-1 truncate text-left text-[color:var(--color-text-tertiary)]",
  more: "flex h-7 items-center px-2 text-body text-[color:var(--color-text-tertiary)]",
} as const;

/** The window's own Tab moves the keyboard without scrolling to it. */
const scrollIntoSight = (event: FocusEvent<HTMLElement>) => event.currentTarget.scrollIntoView?.({ block: "nearest" });

/** The files a question is about. A list only read that is longer than its room is a stop of the keyboard, which scrolls it. */
export function QuestionFiles({ labelledBy, files, unlisted, onSee }: {
  labelledBy: string;
  files: readonly (Pick<AskedFile, "path"> & Partial<AskedFile>)[];
  /** How many more there are than `files` names. */
  unlisted: number;
  /** Opens a file; without it the rows are only read. */
  onSee?: (path: string) => void;
}) {
  const t = useTranslations("atlasGit.act");
  const list = useRef<HTMLUListElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useLayoutEffect(() => {
    const drawn = list.current;
    // What fits is known only once it is laid out.
    if (drawn) setScrolls(drawn.scrollHeight > drawn.clientHeight);
  }, [files.length, unlisted]);
  return (
    <ul ref={list} data-testid="git-question-files" aria-labelledby={labelledBy} tabIndex={scrolls && !onSee ? 0 : undefined} className={LOOK.list}>
      {files.map(({ path, added = null, removed = null }) => {
        const words = (
          <>
            <MiddleCutName path={path} keepEnd={KEPT_NAME_END} wholeUpTo={WHOLE_NAME} isSaidAround={onSee !== undefined} testId="git-question-file" className={LOOK.name} />
            <span dir="rtl" className={LOOK.folder}>
              <bdi dir="ltr">{folderOf(path)}</bdi>
            </span>
            <LineCounts added={added} removed={removed} />
          </>
        );
        return onSee ? (
          <li key={path} title={path}>
            <RowButton aria-label={path} onClick={() => onSee(path)} onFocus={scrollIntoSight} className={cn(LOOK.row, LOOK.press)}>{words}</RowButton>
          </li>
        ) : (
          <li key={path} title={path} className={LOOK.row}>{words}</li>
        );
      })}
      {unlisted > 0 ? <li className={LOOK.more}>{t("moreFiles", { count: unlisted })}</li> : null}
    </ul>
  );
}
