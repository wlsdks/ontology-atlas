import { ChevronRight, CircleUser } from "lucide-react";
import { useFormatter } from "use-intl";

import { cn } from "@/shared/lib/cn";
import type { GitPastCommit } from "@/shared/lib/git/repository/history";
import { controlClass } from "@/shared/ui";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { mergedAlone, readSubject } from "../../lib/read-subject";
import { foundBeside, namesOfRow } from "../../lib/row-names";
import { useCommitMarks } from "../github/use-commit-marks";
import { AFTER_TIME, ALONE_ONLY, BESIDE_ONLY } from "../row-place";
import { RowNames } from "../RowNames";
import { AUTHOR_UNDER_TITLE_MENU, TitleMenu, WORDS_UNDER_TITLE_MENU } from "../TitleMenu";
import { Found, Subject } from "./Subject";

const SECONDARY = "text-[color:var(--color-text-secondary)]";

/** In a wide list, after all that the row says of the commit. It stands empty for the person's own commits, so a sentence ends at one edge in every row. */
const AUTHOR_COLUMN = `@min-[44rem]/list:order-last @min-[44rem]/list:ml-auto @min-[44rem]/list:w-42 @min-[44rem]/list:shrink-0 @min-[44rem]/list:pl-6 ${AUTHOR_UNDER_TITLE_MENU}`;

export interface CommitWords {
  commit: GitPastCommit;
  /** No line over it names its day, so it stands in place of the time. */
  isOffDay: boolean;
  /** Who made it, where that is not the person here. */
  otherAuthor: string | null;
  /** The remote's branch, on the commit it stands on. */
  upstream: string | null;
  found: string | null;
  /** The column's width: a change of it fits the sentence again. */
  room: number;
}

const twoDigits = (figure: number) => String(figure).padStart(2, "0");

/** When a commit was made, as short as the line over it allows: its time, or its month and day. */
export function timeOf(isoTime: string, isOffDay: boolean): string {
  const at = new Date(isoTime);
  return isOffDay ? `${at.getMonth() + 1}/${at.getDate()}` : `${twoDigits(at.getHours())}:${twoDigits(at.getMinutes())}`;
}

/** One commit on one line: when, room for its place on the lines, the names on it, what it did, and its hash. What stands on the lines is drawn over the list (`Lanes`). Its words take no press; the row's button lies under them. */
export function CommitLine({ id, commit, isOffDay, otherAuthor, upstream, found, room, hasMenu = true }: CommitWords & { id: string; hasMenu?: boolean }) {
  const { prefix, title } = readSubject(commit);
  const { state, environments } = useCommitMarks(commit.hash);
  const short = commit.merge ? mergedAlone(title) : title;
  // What a search found stays in sight.
  const isFoundShort = found === null || short.toLowerCase().includes(found.toLowerCase());
  const beside = foundBeside(commit, found);
  const author = otherAuthor ?? (beside?.as === "author" ? beside.text : null);
  const names = namesOfRow(commit, { upstream, environments, found });
  return (
    <span className={cn("pointer-events-none relative flex h-7 min-w-0 shrink-0 items-center text-body tracking-body whitespace-nowrap", SECONDARY)}>
      <time dateTime={commit.isoTime} data-testid="git-row-time" className="w-9.5 shrink-0 text-right tabular-nums">{timeOf(commit.isoTime, isOffDay)}</time>
      {state === null ? null : <span className="sr-only">{state}</span>}
      <span className={cn("ml-3 flex min-w-0 flex-1 items-center pl-[calc(var(--git-lanes)+--spacing(3.5))]", WORDS_UNDER_TITLE_MENU)}>
        {names.shown.length === 0 ? null : <RowNames id={`${id}-beside`} found={found} {...names} />}
        <Subject id={`${id}-title`} prefix={prefix} text={isFoundShort ? short : title} whole={prefix === null ? title : `${prefix} ${title}`} found={found} room={room} />
        {author === null ? (
          <span aria-hidden className={cn("hidden @min-[44rem]/list:block", AUTHOR_COLUMN)} />
        ) : (
          <span id={`${id}-author`} title={author} data-testid="git-row-author" className={cn("flex shrink-0 items-center gap-1.25 @max-[44rem]/list:ml-3 @max-[44rem]/list:max-w-2/5", beside?.as !== "author" && ALONE_ONLY, AUTHOR_COLUMN)}>
            <CircleUser aria-hidden size={ICON_SIZE.md} className="shrink-0 @min-[44rem]/list:hidden" />
            <span data-author-name="" className="min-w-0 truncate @min-[44rem]/list:flex-1"><Found text={author} found={found} /></span>
          </span>
        )}
        {beside === null || beside.as === "author" ? null : <span className={cn("ml-3 shrink-0", beside.as === "kind" && BESIDE_ONLY)}><Found text={beside.text} found={found} /></span>}
      </span>
      {hasMenu ? <TitleMenu /> : null}
      <span data-testid="git-row-hash" className={cn("ml-6 shrink-0 font-mono text-label", ALONE_ONLY)}>{commit.shortHash}</span>
    </span>
  );
}

/** In the row's button, over the time and over what stands on the line: a hover says the whole date, and the state in a word. */
export function CommitSpots({ commit, mark }: { commit: GitPastCommit; /** Where its mark stands from the first lane on. */ mark: number }) {
  const format = useFormatter();
  const { state } = useCommitMarks(commit.hash);
  const whole = format.dateTime(new Date(commit.isoTime), { dateStyle: "long", timeStyle: "short" });
  return (
    <span aria-hidden className="absolute bottom-0 left-(--git-row-out) h-7">
      <span title={whole} data-testid="git-row-date" className="absolute inset-y-0 left-0 w-9.5" />
      {state === null ? null : <span title={state} className={cn("absolute inset-y-0 w-4.75 -translate-x-1/2", AFTER_TIME)} style={{ marginLeft: mark }} />}
    </span>
  );
}

/** What the description of a row says of its commit: the names on it, and another person who made it. */
export const describedBy = (id: string, { commit, otherAuthor, upstream }: Pick<CommitWords, "commit" | "otherAuthor" | "upstream">) =>
  cn((upstream !== null || commit.tags.length > 0) && `${id}-beside`, otherAuthor !== null && `${id}-author`);

/** Opens what a merge brought, in the room between the lines and the names. */
export function FoldPress({ id, label, isOpen, tabIndex, testId, onFocus, onToggle }: { id?: string; label: string; isOpen: boolean; tabIndex: number; testId: string; onFocus: () => void; onToggle: () => void }) {
  return (
    <button
      type="button"
      id={id}
      data-testid={testId}
      aria-label={label}
      title={label}
      aria-expanded={isOpen}
      tabIndex={tabIndex}
      onFocus={onFocus}
      onClick={onToggle}
      className={controlClass({
        shape: "link",
        tone: "secondary",
        hoverInk: "strong",
        className: cn("absolute bottom-0 left-[calc(var(--git-row-out)+--spacing(11)+var(--git-lanes))] z-1 h-7 w-5 justify-end pr-0.5", !isOpen && "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"),
      })}
    >
      <ChevronRight aria-hidden size={ICON_SIZE.sm} className={cn("transition-transform", isOpen && "rotate-90")} />
    </button>
  );
}
