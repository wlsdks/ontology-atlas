import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, Pencil, Plus, Search } from "lucide-react";
import { useTranslations } from "use-intl";

import type { ListedRefs, LocalBranch } from "@/shared/contract/git-history";
import { cn } from "@/shared/lib/cn";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { Input } from "@/shared/ui/fields/input";
import { menuRow, menuSurface } from "@/shared/ui/surfaces/menu-surface";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { CutName, folderNameOf, LaneMark, PlainBranchMark, BRANCH_INK, newestFirst, useCommitAge, type LaneInk } from "@/widgets/git-repository";

/** More branches than this of one kind are found by typing. */
const ROWS_OF_A_KIND = 50;
const KEPT_END = 12;
const QUIET = "text-[color:var(--color-text-tertiary)]";
/** Names stand on one edge, behind the seat of the tick. */
const TICK_SEAT = "flex w-5 shrink-0 justify-center";

const LineOf = ({ ink }: { ink: LaneInk | undefined }) => (ink === undefined ? <PlainBranchMark /> : <LaneMark ink={BRANCH_INK[ink]} />);

/**
 * The branches under a press: a field, the checked-out one, the others, those other worktrees have open, and
 * *New branch* where one can be asked for. Enter picks the marked one.
 */
export function BranchFinder({ id, refs, inks, chosen, onPick, onNew, onRename, isInPanel = false }: {
  id: string;
  refs: ListedRefs;
  /** Of each branch that has a line in History, by its name. */
  inks: ReadonlyMap<string, LaneInk>;
  /** The branch that was picked before, which has the tick and the mark; without one the checked-out branch has the tick. */
  chosen?: string;
  onPick: (branch: LocalBranch) => void;
  /** With what was typed where no branch has that name. */
  onNew?: (name: string) => void;
  /** Changes the name of the checked-out branch, which has no row in the sidebar to do it from. */
  onRename?: (branch: string) => void;
  /** It opens low in a panel, where less of the page is left under it. */
  isInPanel?: boolean;
}) {
  const ageOf = useCommitAge();
  const t = useTranslations("atlasGit");
  const optionId = useId();
  const [typed, setTyped] = useState("");
  /** `null` for the one picked before, else the first beside the checked-out one. */
  const [marked, setMarked] = useState<number | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => field.current?.focus({ preventScroll: true }), []);

  const words = typed.trim().toLowerCase();
  const { current, free, held, left } = useMemo(() => {
    const found = refs.branches.filter((branch) => branch.name.toLowerCase().includes(words));
    const others = found.filter((branch) => !branch.isCurrent).sort(newestFirst);
    const isFree = (branch: LocalBranch) => branch.openIn === null;
    const parts = [others.filter(isFree), others.filter((branch) => !isFree(branch))] as const;
    const [first, second] = parts.map((part) => part.slice(0, ROWS_OF_A_KIND)) as [LocalBranch[], LocalBranch[]];
    return { current: found.find((branch) => branch.isCurrent) ?? null, free: first, held: second, left: others.length - first.length - second.length };
  }, [refs, words]);
  const here = refs.branches.find((branch) => branch.isCurrent);
  const own = current === null ? [] : [current];
  const options = [...own, ...free, ...held];
  const ticked = chosen ?? current?.name;
  const standing = chosen === undefined || words !== "" ? -1 : options.findIndex((branch) => branch.name === chosen);
  const at = Math.min(marked ?? (standing === -1 ? own.length : standing), options.length - 1);
  const isNew = words !== "" && options.length === 0;

  const mark = (next: number) => {
    setMarked(next);
    list.current?.querySelector(`[data-option="${next}"]`)?.scrollIntoView({ block: "nearest" });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(event)) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (options.length > 0) mark(Math.min(options.length - 1, Math.max(0, at + (event.key === "ArrowDown" ? 1 : -1))));
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (options[at]) onPick(options[at]);
      else if (isNew) onNew?.(typed.trim());
    }
  };
  const row = (branch: LocalBranch, index: number) => (
    <li
      key={branch.name}
      id={`${optionId}-${index}`}
      role="option"
      aria-selected={index === at}
      data-option={index}
      data-branch={branch.name}
      onPointerMove={() => setMarked(index)}
      onClick={() => onPick(branch)}
      className={cn(menuRow("app", { active: index === at }), "h-8 cursor-default gap-1.5 px-1")}
    >
      <span aria-hidden className={TICK_SEAT}>{branch.name === ticked ? <Check size={ICON_SIZE.md} /> : <LineOf ink={inks.get(branch.name)} />}</span>
      <CutName name={branch.name} keepEnd={KEPT_END} className="flex-1" />
      <span className={cn("max-w-44 shrink-0 truncate pr-1.5 pl-3 text-label tabular-nums", QUIET)}>
        {branch.openIn !== null ? folderNameOf(branch.openIn) : branch.committedAt === null || branch.isCurrent ? null : ageOf(branch.committedAt)}
      </span>
    </li>
  );
  return (
    <div id={id} data-testid="git-branch-list" className={cn(menuSurface("app"), "absolute top-full z-10 mt-1.5 p-1.5", isInPanel ? "-left-10.5 w-[calc(100%+--spacing(10.5))]" : "left-0 w-[min(420px,calc(100vw-6rem))]")}>
      <div className="relative">
        <Search aria-hidden size={ICON_SIZE.md} className={cn("pointer-events-none absolute top-1/2 left-2.5 z-1 -translate-y-1/2", QUIET)} />
        <Input
          ref={field}
          type="text"
          size="md"
          role="combobox"
          aria-expanded
          aria-controls={`${optionId}-list`}
          aria-activedescendant={options.length > 0 ? `${optionId}-${at}` : undefined}
          aria-label={t("finder.find")}
          placeholder={t("finder.find")}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setMarked(null);
            list.current?.scrollTo({ top: 0 });
          }}
          onKeyDown={onKeyDown}
          className="[&_input]:pl-8"
        />
      </div>
      <ul ref={list} id={`${optionId}-list`} role="listbox" aria-label={t("side.branches")} className={cn("mt-1.5 overflow-y-auto [scrollbar-width:none]", isInPanel ? "max-h-[min(320px,40vh)]" : "max-h-[min(520px,60vh)]")}>
        {[...own, ...free].map((branch, index) => row(branch, index))}
        {held.length > 0 ? <li role="presentation" className={cn("flex h-8 items-end pb-1 pl-7.5 text-body", QUIET)}>{t("finder.elsewhere")}</li> : null}
        {held.map((branch, index) => row(branch, own.length + free.length + index))}
        {left > 0 ? <li role="presentation" className={cn("flex h-8 items-center pl-7.5 text-body", QUIET)}>{t("side.more", { count: left })}</li> : null}
        {options.length === 0 ? <li role="presentation" className={cn("flex h-8 items-center pl-7.5 text-body", QUIET)}>{t("side.noMatch")}</li> : null}
      </ul>
      {onNew === undefined ? null : <hr className="my-1.5 border-t border-[color:var(--color-border-soft)]" />}
      {onNew === undefined ? null : <button type="button" data-testid="git-finder-new" onClick={() => onNew(isNew ? typed.trim() : "")} className={cn(menuRow("app"), "h-8 gap-1.5 px-1")}>
        <span aria-hidden className={cn(TICK_SEAT, QUIET)}><Plus size={ICON_SIZE.md} /></span>
        {isNew ? <span className="flex min-w-0 gap-1.5">{t("act.newBranch")}<span className="min-w-0 truncate font-mono">{typed.trim()}</span></span> : t("finder.new")}
      </button>}
      {onRename === undefined || here === undefined ? null : <button type="button" data-testid="git-finder-rename" onClick={() => onRename(here.name)} className={cn(menuRow("app"), "h-8 gap-1.5 px-1")}>
        <span aria-hidden className={cn(TICK_SEAT, QUIET)}><Pencil size={ICON_SIZE.md} /></span>
        {t("finder.rename")}
      </button>}
    </div>
  );
}
