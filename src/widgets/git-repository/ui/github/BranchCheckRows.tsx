import { useRef, useState } from "react";
import { useTranslations } from "use-intl";

import type { BranchChecks, GithubRuns } from "@/shared/contract/git-history";
import { cn } from "@/shared/lib/cn";
import { useRovingRows } from "@/shared/lib/list-rows/use-roving-rows";
import { RowButton } from "@/shared/ui";
import { GIT_ROW_OPEN } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { markOf } from "../../lib/github/check-states";
import type { LaneInk } from "../../lib/tree/inks";
import { useNews } from "../../model/github/use-github";
import { BRANCH_INK } from "../branch-ink";
import { SideName } from "../side/SideName";
import { ANSWER_IN } from "./answer-in";
import { CHECK_WORD, CheckGlyph } from "./CheckGlyph";
import { useMoment, useStateWord } from "./use-github-words";

/** Of the branches that passed, so many before a press shows the others. */
const PASSED_AT_A_LOOK = 5;
const PRIMARY = "text-[color:var(--color-text-primary)]";
const SECONDARY = "text-[color:var(--color-text-secondary)]";
const TERTIARY = "text-[color:var(--color-text-tertiary)]";
const EMPHASIS = "font-[var(--font-weight-emphasis)]";
const FOCUS_ROW = "absolute inset-0 rounded-[inherit]";

/** A row names its branch; two forks can have one of the same name. */
export const rowKey = ({ owner, name }: Pick<BranchChecks, "owner" | "name">): string => (owner === null ? name : `${owner}:${name}`);

/** One row a branch, for the commit of its newest run, the gravest first as Rust orders them. */
export function BranchCheckRows({ answer: { branches, askedAt }, inks, isSlim, opened, hintOf, onOpen }: {
  answer: GithubRuns;
  /** Of each branch that has a line in History, by its name. */
  inks: ReadonlyMap<string, LaneInk>;
  isSlim: boolean;
  /** The row whose commit is open beside it. */
  opened: string | null;
  /** What pressing the row costs, where it asks GitHub. */
  hintOf: (branch: BranchChecks) => string | undefined;
  onOpen: (branch: BranchChecks) => void;
}) {
  const t = useTranslations("atlasGit.github");
  const [isWhole, setWhole] = useState(false);
  const passed = branches.filter(({ state }) => state === "passed");
  const held = isWhole ? [] : passed.slice(PASSED_AT_A_LOOK);
  const shown = held.length === 0 ? branches : branches.filter((branch) => !held.includes(branch));
  const news = useNews(askedAt, new Map(branches.map((branch) => [rowKey(branch), `${branch.hash} ${branch.state}`])));
  const listRef = useRef<HTMLUListElement>(null);
  const { onKeyDown, onRowFocus, tabIndexOf } = useRovingRows({ count: shown.length + (held.length > 0 ? 1 : 0), listRef });
  return (
    <ul ref={listRef} aria-label={t("place")} data-testid="git-github-branches" onKeyDown={onKeyDown} className="mr-2.5 -ml-(--git-row-out) pt-2 pb-4">
      {shown.map((branch, index) => {
        const key = rowKey(branch);
        const isOpen = key === opened;
        const stop = { "data-row-index": index, tabIndex: tabIndexOf(index), onFocus: () => onRowFocus(index) };
        return (
          <li key={`${key} ${news.has(key) ? askedAt : ""}`} data-testid="git-github-branch" data-branch-checks={key} data-state={branch.state} className={cn("relative h-14 pr-4 pl-[calc(var(--git-row-out)+0.125rem)] text-body", isOpen ? GIT_ROW_OPEN : "rounded-card hover:bg-[color:var(--color-overlay-1)]", news.has(key) && ANSWER_IN)}>
            <RowButton {...stop} title={hintOf(branch)} aria-labelledby={`git-checks-${index}`} aria-current={isOpen ? "true" : undefined} onClick={() => onOpen(branch)} className={FOCUS_ROW} />
            <BranchRow id={`git-checks-${index}`} branch={branch} ink={branch.owner === null ? inks.get(branch.name) : undefined} isSlim={isSlim} />
          </li>
        );
      })}
      {held.length === 0 ? null : (
        <li className="relative h-9 rounded-card">
          <RowButton
            data-row-index={shown.length}
            tabIndex={tabIndexOf(shown.length)}
            onFocus={() => onRowFocus(shown.length)}
            onClick={() => setWhole(true)}
            className={cn("h-9 rounded-card py-0 text-body", TERTIARY, isSlim ? "pl-[calc(var(--git-row-out)+--spacing(7.5))]" : "pl-[calc(var(--git-row-out)+--spacing(35))]")}
          >
            {t("row.more", { count: held.length })}
          </RowButton>
        </li>
      )}
    </ul>
  );
}

function BranchRow({ id, branch, ink, isSlim }: { id: string; branch: BranchChecks; ink: LaneInk | undefined; isSlim: boolean }) {
  const t = useTranslations("atlasGit.github");
  const stateWord = useStateWord();
  const momentOf = useMoment();
  const { state, githubWord, title, workflows, passed, otherPassed, newerHere, startedAt, shortHash } = branch;
  const mark = markOf(state);
  const hasPassed = state === "passed";
  const name = (
    <SideName
      name={rowKey(branch)}
      hasPrefix={branch.owner === null}
      prefixInk={TERTIARY}
      // The default branch has the ink of plain words in History; here it is a name like the others.
      className={cn(EMPHASIS, ink === undefined || ink === "trunk" ? PRIMARY : BRANCH_INK[ink])}
    />
  );
  const commit = <p title={title ?? undefined} className={cn("truncate", SECONDARY)}>{title ?? t("row.notHere")}</p>;
  const word = <span className={cn(CHECK_WORD[mark], !hasPassed && EMPHASIS)}>{stateWord(state, githubWord)}</span>;
  const time = startedAt === null ? null : <time dateTime={startedAt} className={cn("text-label whitespace-nowrap tabular-nums", TERTIARY)}>{momentOf(startedAt)}</time>;
  if (isSlim)
    return (
      <div id={id} className="pointer-events-none relative grid h-full grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-x-3">
        <CheckGlyph state={mark} size={ICON_SIZE.lg} />
        <span className="min-w-0">{name}{commit}</span>
        <span className="flex flex-col items-end text-label whitespace-nowrap">{word}{time}</span>
      </div>
    );
  const names = workflows.join(", ");
  const more = !hasPassed && otherPassed > 0 ? t("row.othersPassed", { count: otherPassed }) : newerHere !== null && newerHere > 0 ? t("row.newerHere", { count: newerHere }) : null;
  return (
    <div id={id} className="pointer-events-none relative grid h-full grid-cols-[118px_minmax(0,1.25fr)_minmax(0,1fr)_92px_82px] items-center gap-x-5">
      <span className="flex items-center gap-2 whitespace-nowrap"><CheckGlyph state={mark} size={ICON_SIZE.lg} />{word}</span>
      <span className="min-w-0">{name}{commit}</span>
      <span className="min-w-0">
        <p title={hasPassed ? undefined : names} className={cn("truncate", hasPassed ? TERTIARY : PRIMARY)}>{hasPassed ? t("row.allPassed", { count: passed }) : names}</p>
        {more === null ? null : <p title={more} className={cn("truncate text-label", TERTIARY)}>{more}</p>}
      </span>
      <span className="text-right">{time}</span>
      <span className={cn("text-right font-mono text-label", TERTIARY)}>{shortHash.slice(0, 8)}</span>
    </div>
  );
}
