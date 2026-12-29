import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "use-intl";

import type { ListedRefs, LocalBranch } from "@/shared/contract/git-history";
import { cn } from "@/shared/lib/cn";
import { gitRepositoryChanges } from "@/shared/lib/git/repository/changes";
import { gitRepositoryCommit } from "@/shared/lib/git/repository/history";
import { useDismissibleMenu } from "@/shared/lib/overlays/use-dismissible-menu";
import { Button } from "@/shared/ui";
import { KeyMark } from "@/shared/ui/controls/key-mark";
import { menuSurface } from "@/shared/ui/surfaces/menu-surface";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { BRANCH_INK, BranchName, readSubject, type LaneInk } from "@/widgets/git-repository";

import { nameAsTyped, prefixesOf, wholeName } from "../../model/new-branch-name";
import { BranchFinder } from "./BranchFinder";
import { NewBranchField } from "./NewBranchField";

/** What a new branch is asked with. */
export interface NewBranch {
  /** Typed already, in the list of branches. */
  name: string;
  /** Another commit than the checked-out one, as a tag is; `null` for that one. */
  start: { name: string; commit: string } | null;
}

/** Why no branch can be made in this folder now; `isAgent` where another worktree is the way out. */
export interface NewBranchWait {
  words: string;
  isAgent: boolean;
}

const FILES_NAMED = 3;
const NAME_FIELD = "input";
/** A longer name of the start takes the room of its commit's title: its end tells it from others. */
const NAME_BESIDE_TITLE = 20;
const QUIET = "text-[color:var(--color-text-tertiary)]";
/** Kept free between the panel and the page's edge. */
const EDGE_MARGIN = 12;
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** Rows of the drawing, in pixels: the new branch, the files that come along, the start. */
const ROW = 36;
const FILES_ROW = 44;

/** The new branch leaving the line it starts on. The way is dashed while files travel along it. */
function Lane({ hasFiles, ink, startInk }: { hasFiles: boolean; ink: string; startInk: string }) {
  const height = ROW * 2 + (hasFiles ? FILES_ROW : 0);
  const start = height - ROW / 2;
  return (
    <svg aria-hidden width={34} height={height} fill="none" strokeWidth={2} stroke="currentColor" className="absolute top-0 left-0">
      <path d={`M9 ${start}V${height}`} className={startInk} />
      <path d={`M23 ${ROW / 2 + 5.5}V${start - 20}C23 ${start - 8} 9 ${start - 12} 9 ${start}`} strokeDasharray={hasFiles ? "2 4" : undefined} className={ink} />
      <circle cx={23} cy={ROW / 2} r={4.5} className={ink} />
      <circle cx={9} cy={start} r={4} stroke="none" fill="currentColor" className={startInk} />
    </svg>
  );
}

/**
 * Asks for the name of a branch and shows what the press will do: where it starts, that it becomes the
 * checked-out one, and which uncommitted files come along. Where an agent works in this folder nothing can be
 * switched under it, so the press makes the branch in a new worktree.
 */
export function NewBranchPanel({ vaultPath, asked, refs, headCommit, headName, files, inks, isBusy, wait, onCreate, onWorktree, onCancel }: {
  vaultPath: string;
  asked: NewBranch;
  refs: ListedRefs | null;
  headCommit: string | null;
  /** The checked-out branch, or the short hash of its commit. */
  headName: string;
  /** Uncommitted files, which come along. */
  files: number;
  inks: ReadonlyMap<string, LaneInk>;
  isBusy: boolean;
  wait: NewBranchWait | null;
  /** Answers why the name cannot be taken; `null` once it is made or something else stands against it. */
  onCreate: (name: string, start: NewBranch["start"]) => Promise<string | null>;
  /** Goes on where a worktree is made of the name and the branch it starts from; `null` where none can be. */
  onWorktree: ((name: string, startsFrom: string) => void) | null;
  onCancel: () => void;
}) {
  const t = useTranslations("atlasGit.act");
  const tRefused = useTranslations("atlasGit.refused");
  const prefixes = useMemo(() => prefixesOf(refs?.branches ?? []), [refs]);
  const [typed, setTyped] = useState(() => nameAsTyped(asked.name, { prefix: asked.name === "" ? (prefixes[0] ?? "") : "", rest: "" }, prefixes));
  const [start, setStart] = useState(asked.start);
  const [refusal, setRefusal] = useState<string | null>(null);
  const { open: isPicking, setOpen: setPicking, ref: pickerRef } = useDismissibleMenu({ closeOnFocusAway: true });

  const name = wholeName(typed);
  const isTaken = refs?.branches.some((branch) => branch.name === name) ?? false;
  const startName = start?.name ?? headName;
  const startCommit = start?.commit ?? headCommit;
  const startBranch = refs?.branches.find((branch) => (start === null ? branch.isCurrent : branch.name === start.name && branch.hash === start.commit)) ?? null;
  const makesWorktree = wait?.isAgent === true && onWorktree !== null && startBranch !== null;
  const canCreate = name !== "" && !isTaken && (wait === null || makesWorktree);
  const comesAlong = !makesWorktree && files > 0;

  /** `null` while they are read, and then their line is kept. */
  const [names, setNames] = useState<readonly string[] | null>(null);
  useEffect(() => {
    let isStanding = true;
    // Without them the count alone is said.
    gitRepositoryChanges(vaultPath).then((changes) => isStanding && setNames((changes?.rows ?? []).slice(0, FILES_NAMED).map(({ path }) => nameOf(path))), () => isStanding && setNames([]));
    return () => void (isStanding = false);
  }, [vaultPath, files]);
  /** The title of a commit no branch of the list ends in. */
  const [read, setRead] = useState<{ hash: string; title: string } | null>(null);
  const unread = startBranch === null ? startCommit : null;
  useEffect(() => {
    if (unread === null) return undefined;
    let isStanding = true;
    gitRepositoryCommit(vaultPath, unread).then((commit) => isStanding && commit && setRead({ hash: unread, title: readSubject(commit).title }), () => {});
    return () => void (isStanding = false);
  }, [vaultPath, unread]);
  const title = startBranch === null ? (read?.hash === startCommit ? read.title : "") : readSubject({ subject: startBranch.subject, pullRequestTitle: null }).title;

  const isLongStart = startName.length > NAME_BESIDE_TITLE;

  const box = useRef<HTMLFormElement>(null);
  // The press stands further right than the panel has room for on a narrow page.
  useLayoutEffect(() => {
    const [panel, page] = [box.current, box.current?.closest("main")];
    if (!panel || !page) return;
    const past = panel.getBoundingClientRect().right - (page.getBoundingClientRect().right - EDGE_MARGIN);
    if (past > 0) panel.style.left = `${-past}px`;
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canCreate || isBusy) return;
    if (makesWorktree) onWorktree(name, startBranch.name);
    else setRefusal(await onCreate(name, start));
  };
  const chooseStart = (branch: LocalBranch) => {
    setStart(branch.isCurrent ? null : { name: branch.name, commit: branch.hash });
    setPicking(false);
    // The next Enter makes the branch.
    box.current?.querySelector<HTMLElement>(NAME_FIELD)?.focus({ preventScroll: true });
  };
  // What is checked out now gives the colour of the checked-out branch to the new one.
  const ink: LaneInk = makesWorktree ? "trunk" : "mine";
  const standing = inks.get(startName) ?? "trunk";
  const startInk: LaneInk = standing === "mine" && !makesWorktree ? "trunk" : standing;
  const worktree = onWorktree !== null && startBranch !== null && !makesWorktree && wait === null ? startBranch.name : null;
  return (
    <form ref={box} onSubmit={(event) => void submit(event)} data-testid="git-new-branch-form" className={cn(menuSurface("app"), "absolute top-full left-0 z-10 mt-3.5 w-[min(420px,calc(100vw-6rem))] p-3.5 text-left whitespace-normal")}>
      <NewBranchField
        value={typed}
        prefixes={prefixes}
        error={isTaken ? tRefused("nameTaken", { branch: name }) : refusal}
        onChange={(next) => {
          setTyped(next);
          setRefusal(null);
        }}
      />
      <div data-testid="git-new-branch-drawing" className="relative mt-3.5 pl-10.5 text-body leading-body">
        <Lane hasFiles={comesAlong} ink={BRANCH_INK[ink]} startInk={BRANCH_INK[startInk]} />
        <div className="flex h-9 items-center gap-3">
          <span className="flex min-w-0 flex-1">{name === "" ? <span className={QUIET}>{t("newBranch")}</span> : <BranchName name={name} ink={ink} />}</span>
          <span className={cn("shrink-0 text-label leading-body", QUIET)}>{t(makesWorktree ? "opensInWorktree" : "becomesCurrent")}</span>
        </div>
        {comesAlong ? (
          <div className="flex h-11 flex-col justify-center">
            <p className="truncate text-[color:var(--color-text-secondary)]">{t(start === null ? "filesCome" : "filesAsk", { count: files })}</p>
            {names === null ? <p aria-hidden className="font-mono text-label">&nbsp;</p> : names.length > 0 ? <p className={cn("truncate font-mono text-label", QUIET)}>{[names.join(", "), files > names.length ? t("moreFiles", { count: files - names.length }) : ""].filter(Boolean).join(" ")}</p> : null}
          </div>
        ) : null}
        <div ref={pickerRef} className="relative flex h-9 items-center gap-3">
          {refs === null ? (
            <BranchName name={startName} ink={startInk} />
          ) : (
            <Button size="sm" variant="outline" data-testid="git-new-branch-start" aria-haspopup="listbox" aria-expanded={isPicking} aria-label={t("startsAt", { name: startName })} onClick={() => setPicking(!isPicking)} className={cn("gap-1.5 px-3", isLongStart ? "min-w-0 shrink" : "max-w-48 shrink-0")}>
              <BranchName name={startName} ink={startInk} />
              <ChevronDown aria-hidden size={ICON_SIZE.sm} className={cn("shrink-0", QUIET)} />
            </Button>
          )}
          {isLongStart ? null : <span title={title} className="min-w-0 flex-1 truncate text-[color:var(--color-text-secondary)]">{title}</span>}
          <span className={cn("ml-auto shrink-0 text-label leading-body", QUIET)}>{t("menuFrom")}</span>
          {isPicking && refs !== null ? <BranchFinder id="git-new-branch-starts" refs={refs} inks={inks} chosen={startBranch?.name} onPick={chooseStart} isInPanel /> : null}
        </div>
      </div>
      {wait === null ? null : <p data-testid="git-new-branch-wait" className="mt-3 rounded-chip bg-[color:var(--color-overlay-2)] px-3 py-2 text-body text-pretty text-[color:var(--color-text-secondary)]">{makesWorktree ? t("worktreeInstead") : wait.words}</p>}
      <div className="mt-3.5 flex items-center gap-2">
        {worktree === null ? null : <Button size="sm" variant="ghost" data-testid="git-new-branch-worktree" disabled={name === "" || isTaken} onClick={() => onWorktree?.(name, worktree)} className="-ml-3.5">{t("createInWorktree")}</Button>}
        <span className="flex-1" />
        <Button size="sm" variant="ghost" onClick={onCancel} className="text-[color:var(--color-text-secondary)]">{t("cancel")}</Button>
        <Button size="sm" type="submit" data-testid="git-new-branch-create" disabled={!canCreate} busy={isBusy} className="gap-2">
          {t(makesWorktree ? "createInWorktree" : "create")}
          <KeyMark>↵</KeyMark>
        </Button>
      </div>
    </form>
  );
}
