import { useRef, useState } from "react";
import { useTranslations } from "use-intl";

import type { BranchChecks, GithubRuns } from "@/shared/contract/git-history";
import { cn } from "@/shared/lib/cn";
import { useRovingRows } from "@/shared/lib/list-rows/use-roving-rows";
import { RowButton } from "@/shared/ui";
import { GIT_ROW_OPEN } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { daysOfLine } from "../../lib/days-of-line";
import { markOf } from "../../lib/github/check-states";
import { useNews } from "../../model/github/use-github";
import { timeOf } from "../history/CommitLine";
import { useDayWords } from "../history/use-day-words";
import { DAY } from "../ListLine";
import { AFTER_LINES_IN_ROW, ALONE_ONLY } from "../row-place";
import { SideName } from "../side/SideName";
import { ANSWER_IN } from "./answer-in";
import { CHECK_WORD, CheckGlyph } from "./CheckGlyph";
import { SECTION_HEADING } from "./section-heading";
import { useMoment, useStateWord } from "./use-github-words";

/** Of the branches that passed, so many before a press shows the others. */
const PASSED_AT_A_LOOK = 5;
const PRIMARY = "text-[color:var(--color-text-primary)]";
const SECONDARY = "text-[color:var(--color-text-secondary)]";

/** A row names its branch; two forks can have one of the same name. */
export const rowKey = ({ owner, name }: Pick<BranchChecks, "owner" | "name">): string => (owner === null ? name : `${owner}:${name}`);

/** GitHub names some runs by the ref of their pull request, `refs/pull/7/head`. */
const PULL_REQUEST_REF = /refs\/pull\/(\d+)\/(?:head|merge)$/;
const shownName = (branch: BranchChecks) => rowKey(branch).replace(PULL_REQUEST_REF, "PR #$1");

const startMs = ({ startedAt }: BranchChecks) => (startedAt === null ? -Infinity : Date.parse(startedAt));

/** One row a branch, for the commit of its newest run, in the rows of History. The default branch stands in the figure over them. */
export function BranchCheckRows({ answer, defaultBranch, opened, hintOf, onOpen }: {
  answer: GithubRuns;
  defaultBranch: string | null;
  /** The row whose commit is open beside it. */
  opened: string | null;
  /** What pressing the row costs, where it asks GitHub. */
  hintOf: (branch: BranchChecks) => string | undefined;
  onOpen: (branch: BranchChecks) => void;
}) {
  const t = useTranslations("atlasGit.github");
  const dayWords = useDayWords();
  const [isWhole, setWhole] = useState(false);
  const branches = answer.branches.filter(({ owner, name }) => owner !== null || name !== defaultBranch).sort((a, b) => startMs(b) - startMs(a) || 0);
  const held = isWhole ? [] : branches.filter(({ state }) => state === "passed").slice(PASSED_AT_A_LOOK);
  const shown = held.length === 0 ? branches : branches.filter((branch) => !held.includes(branch));
  const news = useNews(answer.askedAt, new Map(branches.map((branch) => [rowKey(branch), `${branch.hash} ${branch.state}`])));
  const listRef = useRef<HTMLUListElement>(null);
  const { onKeyDown, onRowFocus, tabIndexOf } = useRovingRows({ count: shown.length + (held.length > 0 ? 1 : 0), listRef });
  if (branches.length === 0) return null;
  const days = daysOfLine(new Date());
  return (
    <section aria-labelledby="git-github-branches">
      <h3 id="git-github-branches" className={SECTION_HEADING}>{t("branches")}</h3>
      <ul ref={listRef} aria-labelledby="git-github-branches" data-testid="git-github-branches" onKeyDown={onKeyDown} className="mr-1.5 -ml-(--git-row-out) [--git-lanes:0.875rem]">
        {shown.flatMap((branch, index) => {
          const key = rowKey(branch);
          const isOpen = key === opened;
          const begins = branch.startedAt !== null && days.begins(branch.startedAt);
          const stop = { "data-row-index": index, tabIndex: tabIndexOf(index), onFocus: () => onRowFocus(index) };
          const row = (
            <li key={`${key} ${news.has(key) ? answer.askedAt : ""}`} data-testid="git-github-branch" data-branch-checks={key} data-state={branch.state} className={cn("relative h-7 pr-3.5 pl-(--git-row-out) text-body", isOpen ? GIT_ROW_OPEN : "rounded-card hover:bg-[color:var(--color-overlay-1)]", news.has(key) && ANSWER_IN)}>
              <RowButton {...stop} title={hintOf(branch)} aria-labelledby={`git-checks-${index}`} aria-current={isOpen ? "true" : undefined} onClick={() => onOpen(branch)} className="absolute inset-0 rounded-[inherit]" />
              <BranchRow id={`git-checks-${index}`} branch={branch} isOffDay={branch.startedAt !== null && days.isOff(branch.startedAt)} />
            </li>
          );
          if (branch.startedAt === null || !begins) return [row];
          const day = <li key={`above ${key}`} data-testid="git-day" className={cn("flex h-7 items-center text-body", AFTER_LINES_IN_ROW)}><span className={DAY}>{dayWords(branch.startedAt).text}</span></li>;
          return [day, row];
        })}
        {held.length === 0 ? null : (
          <li className="relative h-7">
            <RowButton size="sm" data-row-index={shown.length} tabIndex={tabIndexOf(shown.length)} onFocus={() => onRowFocus(shown.length)} onClick={() => setWhole(true)} className={cn("h-full min-h-0 rounded-card py-0 text-body hover:bg-[color:var(--color-overlay-1)]", SECONDARY, AFTER_LINES_IN_ROW)}>
              {t("row.more", { count: held.length })}
            </RowButton>
          </li>
        )}
      </ul>
    </section>
  );
}

function BranchRow({ id, branch, isOffDay }: { id: string; branch: BranchChecks; isOffDay: boolean }) {
  const t = useTranslations("atlasGit.github");
  const stateWord = useStateWord();
  const momentOf = useMoment();
  const { state, githubWord, title, newerHere, startedAt, shortHash } = branch;
  const mark = markOf(state);
  const word = stateWord(state, githubWord);
  const newer = newerHere !== null && newerHere > 0 ? t("row.newerHere", { count: newerHere }) : null;
  return (
    <span id={id} className="pointer-events-none relative flex h-full min-w-0 items-center tracking-body whitespace-nowrap">
      <span title={startedAt === null ? undefined : momentOf(startedAt)} className={cn("w-9.5 shrink-0 text-right tabular-nums", SECONDARY)}>{startedAt === null ? null : timeOf(startedAt, isOffDay)}</span>
      <span className="ml-3 grid w-3.5 shrink-0 place-items-center"><CheckGlyph state={mark} size={ICON_SIZE.lg} /></span>
      <span className="ml-3.5 flex max-w-3/5 min-w-0 shrink-0 font-[var(--font-weight-emphasis)]"><SideName name={shownName(branch)} hasPrefix={false} className={PRIMARY} /></span>
      <span className={state === "passed" ? "sr-only" : cn("ml-2.5 shrink-0", state === "failed" || state === "waiting" ? CHECK_WORD[mark] : PRIMARY)}>{word}</span>
      <span className={cn("ml-2.5 min-w-0 flex-1 truncate", SECONDARY)}>{[title ?? t("row.notHere"), newer].filter((words) => words !== null).join(". ")}</span>
      <span className={cn("ml-6 shrink-0 font-mono text-label", SECONDARY, ALONE_ONLY)}>{shortHash}</span>
    </span>
  );
}
