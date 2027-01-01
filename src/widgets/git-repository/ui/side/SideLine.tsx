import type { ReactNode } from "react";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { Button, IconButton, RowButton } from "@/shared/ui";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { AgentState } from "../../lib/agents-on-branches";
import { folderNameOf } from "../../lib/looked-at";
import { behindOf, isGroupOf, type SideRow } from "../../lib/side-rows";
import type { LaneInk } from "../../lib/tree/inks";
import { ROW_MENU_KEYS, RowMenuPress, UNDER_ROW_MENU } from "../acts/RowMenuPress";
import { BRANCH_INK } from "../branch-ink";
import { CheckCounts } from "../github/CheckCounts";
import { ListLine } from "../ListLine";
import { PLACE_GLYPH, SECTION_GLYPH } from "./place-glyph";
import { BESIDE, GROUP_EDGE, INK, LINE, LINE_CARD, LINE_OPEN, LINE_REST, LINE_STILL, MARK_SEAT, NAME_STEP } from "./side-class";
import { AgentMark, HereMark, LaneMark, MergedMark, PlainBranchMark } from "./side-marks";
import { isNameCut, SideName } from "./SideName";
import type { DrawnLine } from "./SideList";

/** What folds says so in one place: after its name and its count. */
const AFTER_COUNT = "ml-1.5 shrink-0";
const LEAVING = "pointer-events-none motion-safe:animate-[overlayFadeOut_var(--motion-fast)_var(--motion-ease)_both]";
const placeOf = (line: DrawnLine, isLeaving: boolean) => ({
  top: line.top,
  height: line.height,
  ...(isLeaving ? { "aria-hidden": true, inert: true } : { "data-line": String(line.key) }),
});

function useHeldWords() {
  const t = useTranslations("atlasGit.place");
  return (commits: number, branch: string) => (commits === 0 ? t("inside", { branch }) : t("notHeld", { count: commits, branch }));
}

/** What an agent does on a branch and how many of its commits the default branch does not have. That files change comes last: it is what may be cut. */
export function BranchFacts({ agent, commits, against, quiet = INK.quiet }: { agent: AgentState | null; commits: number | null; against: string; quiet?: string }) {
  const t = useTranslations("atlasGit");
  const heldWords = useHeldWords();
  const count = commits === null ? null : heldWords(commits, against);
  if (agent === "changing" && count !== null)
    return (
      <>
        <span data-side-count="" className={cn("mr-2 max-w-full shrink-0 truncate", quiet)}>{count}</span>
        {/* Whole or not at all: after the empty item a word without room goes to a second line, which is not drawn. */}
        <span className="flex h-[1lh] min-w-0 flex-1 flex-wrap overflow-hidden">
          <span aria-hidden className="h-full w-px" />
          <span data-side-agent={agent} className={cn("shrink-0 font-[var(--font-weight-emphasis)] whitespace-nowrap", INK.strong)}>{t("agent.row.changing")}</span>
        </span>
      </>
    );
  return (
    <>
      {agent === null ? null : <span data-side-agent={agent} className={cn("mr-2 shrink-0 font-[var(--font-weight-emphasis)]", agent === "waiting" ? INK.waiting : INK.strong)}>{t(`agent.row.${agent}`)}</span>}
      {count === null ? null : <span data-side-count="" className={cn("truncate", quiet)}>{count}</span>}
    </>
  );
}

const GROUP_HINT = { withProvider: false, side: "right", panelClassName: "pointer-events-none max-w-80 px-3 py-2" } as const;
const GROUP_COUNT = "ml-1.75 shrink-0 font-normal tabular-nums";

/** Heads the branches that are not merged. It leads nowhere, so the arrows pass it. */
export function SideHeading({ line, isLeaving, against }: { line: DrawnLine; isLeaving: boolean; against: string | null }) {
  const t = useTranslations("atlasGit.side");
  if (line.item.kind !== "heading") return null;
  return (
    <ListLine {...placeOf(line, isLeaving)} data-testid="git-side-heading" className={cn("pt-1.5 pr-5 pl-[calc(var(--git-name)-1.75rem)] text-body", isLeaving && LEAVING)}>
      <Tooltip {...GROUP_HINT} content={t("notMergedHint", { branch: against ?? "" })}>
        <span className="flex min-w-0 items-center">
          <span className={cn("min-w-0 truncate", INK.plain)}>{line.item.text}</span>
          <span className={cn(GROUP_COUNT, INK.quiet)}>{line.item.beside}</span>
        </span>
      </Tooltip>
    </ListLine>
  );
}

/** One line of the sidebar. The open one wears the ground of the list beside it. */
export function SideLine({ line, isLeaving = false, row, index, isOpen, isFlat, reading, against, ageOf, inks, tabIndex, onFocus, onPress, onNewBranch, onDeleteMerged }: {
  line: DrawnLine;
  /** Its part was folded, and it fades where it stood. */
  isLeaving?: boolean;
  row: SideRow;
  index: number;
  isOpen: boolean;
  /** It was found by its name, and nothing over it says what it is. */
  isFlat: boolean;
  reading: "ontology" | "documents" | null;
  /** What the commits are measured against. */
  against: string | null;
  ageOf: (isoTime: string) => string;
  /** Of each branch that has a line in History, by its name. */
  inks: ReadonlyMap<string, LaneInk>;
  tabIndex: number;
  onFocus: (index: number) => void;
  onPress: () => void;
  onNewBranch: () => void;
  onDeleteMerged: () => void;
}) {
  const t = useTranslations("atlasGit");
  const heldWords = useHeldWords();
  const stop = { "data-row-index": index, tabIndex, onFocus: () => onFocus(index) };
  const frame = { ...placeOf(line, isLeaving), ...(isLeaving ? {} : { "data-testid": "git-side-row", "data-side": row.key }), className: cn(isLeaving && LEAVING) };

  if (row.kind === "note") {
    const words = row.says === "more" ? t("side.more", { count: row.count }) : t(row.says === "noStashes" ? "side.noStashes" : "side.noMatch");
    return (
      <ListLine {...placeOf(line, isLeaving)} className={cn("items-center pr-5", isLeaving && LEAVING)}>
        {/* A stop of the arrows too, or the keyboard would end on a line it cannot leave. */}
        <span {...stop} role={row.says === "noMatch" ? "status" : undefined} className={cn("ml-(--git-name) min-w-0 truncate rounded-micro text-body focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]", INK.quiet)}>
          {words}
        </span>
      </ListLine>
    );
  }

  if (row.kind === "submodule")
    return (
      <ListLine {...frame}>
        <div {...stop} className={cn(LINE, LINE_STILL, "flex items-center", INK.quiet)}>
          {isFlat ? <Mark><SectionMark section="submodules" /></Mark> : null}
          <SideName name={row.path} hasPrefix={false} className="flex-1" />
          <span data-side-beside="" className={cn(BESIDE, "font-mono")}>{row.hash.slice(0, 7)}</span>
        </div>
      </ListLine>
    );

  const Chevron = (row.kind === "section" || row.kind === "folder" || row.kind === "fold") && row.isOpen ? ChevronDown : ChevronRight;
  const press = (ink: string, className: string, content: ReactNode, ground = LINE_REST) => (
    <RowButton
      {...stop}
      aria-current={isOpen ? "true" : undefined}
      aria-expanded={"isOpen" in row ? row.isOpen : undefined}
      aria-keyshortcuts={hasMenu(row) ? ROW_MENU_KEYS : undefined}
      onClick={onPress}
      className={cn(LINE, isOpen ? cn(LINE_OPEN, INK.strong) : cn(ground, ink), className)}
    >
      {content}
    </RowButton>
  );

  switch (row.kind) {
    case "place": {
      const Glyph = PLACE_GLYPH[row.place.kind];
      const name = row.place.kind === "ontology" ? t(`tabs.${reading ?? "ontology"}`) : row.place.kind === "agents" ? t("agents.place") : row.place.kind === "github" ? t("github.place") : t(row.place.kind === "changes" ? "side.changes" : "side.history");
      return (
        <ListLine {...frame}>
          {press(INK.plain, "", <>
            <Mark ink={isOpen ? INK.strong : INK.quiet}><Glyph size={ICON_SIZE.md} /></Mark>
            <span className="min-w-0 flex-1 truncate">{name}</span>
            {row.count === null ? null : <span data-side-beside="" className={cn(BESIDE, INK.strong)}>{t("side.files", { count: row.count })}</span>}
            {row.place.kind === "github" ? <CheckCounts /> : null}
          </>)}
        </ListLine>
      );
    }
    case "section":
      if (row.section === "branches")
        return (
          <ListLine {...frame}>
            {press(INK.strong, "group/title pt-1 pl-[calc(var(--git-name)-var(--side-inset)-1.75rem)]", <>
              <span className="shrink-0 font-[var(--font-weight-strong)]">{t("side.branches")}</span>
              <span className={cn(BESIDE, INK.quiet)}>{row.count}</span>
              <Chevron aria-hidden size={ICON_SIZE.sm} className={cn("ml-9.5 shrink-0", INK.quiet, row.isOpen && "opacity-0 group-hover/title:opacity-100 group-focus-visible/title:opacity-100")} />
            </>)}
            {/* Behind the same words, unseen, so the press stands beside them at any count. */}
            <span className="pointer-events-none absolute inset-y-0 left-[calc(var(--git-name)-1.75rem)] flex items-center pt-1 text-body">
              <span aria-hidden className="invisible font-[var(--font-weight-strong)]">{t("side.branches")}</span>
              <span aria-hidden className={cn(BESIDE, "invisible")}>{row.count}</span>
              <IconButton size="md" tone="muted" hoverInk="strong" hoverSurface="lift" label={t("act.newBranch")} data-testid="git-side-new-branch" onClick={onNewBranch} className="pointer-events-auto ml-1.5 rounded-chip"><Plus aria-hidden size={ICON_SIZE.md} /></IconButton>
            </span>
          </ListLine>
        );
      return (
        <ListLine {...frame}>
          {press(INK.quiet, "", <>
            <Mark><SectionMark section={row.section} /></Mark>
            <span className="min-w-0 truncate">{t(`side.${row.section}`)}</span>
            <span data-side-beside="" className={BESIDE}>{row.count}</span>
            <Chevron aria-hidden size={ICON_SIZE.sm} className={AFTER_COUNT} />
          </>)}
        </ListLine>
      );
    case "folder":
      return (
        <ListLine {...frame}>
          {press(INK.quiet, "", <>
            <SideName name={row.name} hasPrefix={false} />
            <span data-side-beside="" className={BESIDE}>{row.count}</span>
            <Chevron aria-hidden size={ICON_SIZE.sm} className={AFTER_COUNT} />
          </>)}
        </ListLine>
      );
    case "fold": {
      if (isGroupOf(row.holds)) {
        const isMerged = row.holds === "merged";
        const head = press(INK.plain, cn(GROUP_EDGE, "mt-1.5 h-8"), <>
          <span className="min-w-0 truncate">{t(`side.${row.holds}`)}</span>
          <span data-side-beside="" className={cn(GROUP_COUNT, INK.quiet)}>{row.count}</span>
          <Chevron aria-hidden size={ICON_SIZE.sm} className={cn("shrink-0", INK.quiet, isMerged ? "ml-1.5" : "ml-auto", isMerged && row.isOpen && "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100")} />
        </>);
        if (!isMerged) return <ListLine {...frame}>{head}</ListLine>;
        return (
          <ListLine {...frame}>
            <Tooltip {...GROUP_HINT} content={t("side.mergedHint", { branch: against ?? "" })}>{head}</Tooltip>
            {/* Its own width, so the press before it ends where it begins. */}
            <span className="mt-1.5 flex h-8 shrink-0 items-center pr-5 pl-2">
              <Button size="xs" variant="outline" data-testid="git-side-delete-merged" onClick={onDeleteMerged} className="h-6 px-2.25 text-label">{t("deleteBranches.press")}</Button>
            </span>
          </ListLine>
        );
      }
      return (
        <ListLine {...frame}>
          {press(INK.quiet, "", <>
            <span className="min-w-0 truncate">{t("side.showMore", { count: row.count })}</span>
            <Chevron aria-hidden size={ICON_SIZE.sm} className={AFTER_COUNT} />
          </>)}
        </ListLine>
      );
    }
    case "name": {
      const { branch, agent } = row;
      const behind = behindOf(branch);
      const more = [branch?.openIn ? t("side.openIn", { folder: folderNameOf(branch.openIn) }) : null, behind > 0 ? t("bar.toPull", { count: behind }) : null].filter((fact) => fact !== null);
      const says = more.length > 0 || row.title !== row.name;
      const withMenu = !isLeaving && hasMenu(row);
      const isQuiet = row.isDropped === true || row.isLeft === true;
      const at = branch?.committedAt ?? row.madeAt ?? null;
      const age = at === null ? null : ageOf(at);
      const name = <SideName name={row.name} hasPrefix={row.section === "branches" && !row.isLeft} className={cn("flex-1", row.isCard && !isOpen && "font-[var(--font-weight-emphasis)]")} />;
      const beside = row.isDropped ? t("side.dropped") : row.isLeft ? t("side.left") : age;
      const commits = row.standing === "notMerged" && !row.isCard ? row.commits : null;
      const lastCommit = branch === null || age === null ? undefined : t("side.lastCommitAt", { when: age });
      const end = commits !== null
        ? <span data-side-beside="" data-side-commits="" title={lastCommit} className={cn(BESIDE, INK.strong, withMenu && UNDER_ROW_MENU)}>{t("side.commits", { count: commits })}</span>
        : beside === null ? null : <span data-side-beside="" title={beside === age ? lastCommit : undefined} className={cn(BESIDE, INK.quiet, withMenu && UNDER_ROW_MENU)}>{beside}</span>;
      const lane = row.section === "branches" && row.isLeft !== true ? inks.get(row.name) : undefined;
      const ink = lane === undefined ? undefined : BRANCH_INK[lane];
      const mark = agent !== null ? <AgentMark state={agent} ink={ink} /> : branch?.isCurrent ? <HereMark /> : row.standing === "merged" ? <MergedMark /> : ink !== undefined ? <LaneMark ink={ink} /> : row.section === "branches" ? <PlainBranchMark /> : isFlat ? <SectionMark section={row.section} /> : null;
      return (
        <ListLine {...frame}>
          <Tooltip
            withProvider={false}
            side="right"
            showsWhen={(shown) => says || isNameCut(shown)}
            description={more.length > 0 ? more.join(", ") : null}
            panelClassName="pointer-events-none max-w-80 px-3 py-2"
            content={<div data-testid="git-side-hint"><p className="break-words">{row.title}</p>{row.isCard && row.commits !== null ? <p className={INK.quiet}>{heldWords(row.commits, against ?? "")}</p> : null}{more.map((fact) => <p key={fact} className={INK.quiet}>{fact}</p>)}</div>}
          >
            {row.isCard
              ? press(INK.strong, "mb-1 h-12 items-start pt-1.25", <>
                  <Mark className="inset-y-auto top-2">{mark}</Mark>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex min-w-0 items-center">{name}{end}</span>
                    <span className="flex min-w-0 text-label font-normal"><BranchFacts agent={agent} commits={row.commits} against={against ?? ""} /></span>
                  </span>
                </>, LINE_CARD)
              : press(isQuiet ? INK.quiet : row.standing === "notMerged" ? INK.strong : INK.plain, NAME_STEP[row.level === 2 && row.section === "remotes" ? 2 : 1], <>
                  {mark === null ? null : <Mark>{mark}</Mark>}
                  {name}
                  {/* While its files change the last commit's age says less than that. */}
                  {agent === "changing" ? <span data-side-agent={agent} className={cn(BESIDE, INK.strong, withMenu && UNDER_ROW_MENU)}>{t("agent.row.changing")}</span> : <>
                    {agent === null ? null : <span className={cn(BESIDE, withMenu && end === null && UNDER_ROW_MENU)}><BranchFacts agent={agent} commits={null} against="" /></span>}
                    {end}
                  </>}
                </>)}
          </Tooltip>
          {withMenu ? <RowMenuPress className={cn("right-2.5", row.isCard ? "top-0.5" : "inset-y-0 my-auto")} /> : null}
        </ListLine>
      );
    }
  }
}

const WITH_COMMITS: ReadonlySet<string> = new Set(["branch", "remote", "tag", "worktree"]);
/** A new branch can start there at the least; a stash has its acts in its head. */
const hasMenu = (row: SideRow) => row.kind === "name" && WITH_COMMITS.has(row.place.kind);

function SectionMark({ section }: { section: keyof typeof SECTION_GLYPH }) {
  const Glyph = SECTION_GLYPH[section];
  return <Glyph size={ICON_SIZE.md} />;
}

function Mark({ ink = INK.quiet, className, children }: { ink?: string; className?: string; children: ReactNode }) {
  return <span aria-hidden className={cn(MARK_SEAT, "inset-y-0", ink, className)}>{children}</span>;
}
