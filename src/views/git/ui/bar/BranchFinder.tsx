import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, Search } from "lucide-react";
import { useFormatter, useTranslations } from "use-intl";

import type { ListedRefs, LocalBranch } from "@/shared/contract/git-history";
import { cn } from "@/shared/lib/cn";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { Input } from "@/shared/ui/fields/input";
import { menuRow, menuSurface } from "@/shared/ui/surfaces/menu-surface";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { CutName, folderNameOf } from "@/widgets/git-repository";

/** More branches than this of one kind are found by typing. */
const ROWS_OF_A_KIND = 50;
const WHOLE_UP_TO = 36;
const KEPT_END = 12;
const QUIET = "text-[color:var(--color-text-tertiary)]";
/** Names stand on one edge, behind the seat of the tick. */
const TICK_SEAT = "flex w-5 shrink-0 justify-center";

const newestFirst = (a: LocalBranch, b: LocalBranch) => (a.committedAt === b.committedAt ? 0 : (a.committedAt ?? "") < (b.committedAt ?? "") ? 1 : -1);

/**
 * The branches under the checked-out one's name: a field, that one, those used last, those other worktrees have
 * open, and *New branch*. Enter switches to the marked one; one that is open elsewhere is opened to read.
 */
export function BranchFinder({ id, refs, onSwitch, onRead, onNew }: {
  id: string;
  refs: ListedRefs;
  onSwitch: (branch: string) => void;
  onRead: (branch: string) => void;
  /** With what was typed where no branch has that name. */
  onNew: (name: string) => void;
}) {
  const t = useTranslations("atlasGit");
  const format = useFormatter();
  const optionId = useId();
  const [typed, setTyped] = useState("");
  const [marked, setMarked] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [now] = useState(() => new Date());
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
  const options = [...free, ...held];
  const at = Math.min(marked, options.length - 1);
  const isNew = words !== "" && current === null && options.length === 0;

  const press = (branch: LocalBranch) => (branch.openIn === null ? onSwitch(branch.name) : onRead(branch.name));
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
      if (options[at]) press(options[at]);
      else if (isNew) onNew(typed.trim());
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
      onClick={() => press(branch)}
      className={cn(menuRow("app", { active: index === at }), "h-8 cursor-default gap-1.5 px-1")}
    >
      <span aria-hidden className={TICK_SEAT} />
      <CutName name={branch.name} wholeUpTo={WHOLE_UP_TO} keepEnd={KEPT_END} className="flex-1" />
      <span className={cn("max-w-44 shrink-0 truncate pr-1.5 pl-3 text-label tabular-nums", QUIET)}>
        {branch.openIn !== null ? folderNameOf(branch.openIn) : branch.committedAt === null ? null : format.relativeTime(new Date(branch.committedAt), { now, style: "narrow" })}
      </span>
    </li>
  );
  return (
    <div id={id} data-testid="git-branch-list" className={cn(menuSurface("app"), "absolute top-full left-0 z-10 mt-1.5 w-[min(420px,calc(100vw-6rem))] p-1.5")}>
      <div className="relative">
        <Search aria-hidden size={ICON_SIZE.md} className={cn("pointer-events-none absolute top-1/2 left-2.5 z-1 -translate-y-1/2", QUIET)} />
        <Input
          ref={field}
          type="text"
          size="sm"
          role="combobox"
          aria-expanded
          aria-controls={`${optionId}-list`}
          aria-activedescendant={options.length > 0 ? `${optionId}-${at}` : undefined}
          aria-label={t("finder.find")}
          placeholder={t("finder.find")}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            mark(0);
          }}
          onKeyDown={onKeyDown}
          className="[&_input]:pl-8"
        />
      </div>
      <ul ref={list} id={`${optionId}-list`} role="listbox" aria-label={t("side.branches")} className="mt-1.5 max-h-[min(520px,60vh)] overflow-y-auto [scrollbar-width:none]">
        {current ? (
          <li role="option" aria-selected={false} aria-disabled className="flex h-8 items-center gap-1.5 px-1 text-body text-[color:var(--color-text-primary)]">
            <span className={TICK_SEAT}><Check aria-hidden size={ICON_SIZE.md} /></span>
            <CutName name={current.name} wholeUpTo={WHOLE_UP_TO} keepEnd={KEPT_END} />
          </li>
        ) : null}
        {free.map((branch, index) => row(branch, index))}
        {held.length > 0 ? <li role="presentation" className={cn("flex h-8 items-end pb-1 pl-7.5 text-body", QUIET)}>{t("finder.elsewhere")}</li> : null}
        {held.map((branch, index) => row(branch, free.length + index))}
        {left > 0 ? <li role="presentation" className={cn("flex h-8 items-center pl-7.5 text-body", QUIET)}>{t("side.more", { count: left })}</li> : null}
        {current === null && options.length === 0 ? <li role="presentation" className={cn("flex h-8 items-center pl-7.5 text-body", QUIET)}>{t("side.noMatch")}</li> : null}
      </ul>
      <button type="button" data-testid="git-finder-new" onClick={() => onNew(isNew ? typed.trim() : "")} className={cn(menuRow("app"), "mt-1.5 h-8 gap-1.5 px-1")}>
        <span aria-hidden className={TICK_SEAT} />
        {isNew ? <span className="flex min-w-0 gap-1.5">{t("act.newBranch")}<span className="min-w-0 truncate font-mono">{typed.trim()}</span></span> : t("finder.new")}
      </button>
    </div>
  );
}
