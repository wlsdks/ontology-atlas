import type { ReactNode } from "react";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { useTranslations } from "use-intl";

import type { PastDefault } from "@/shared/contract/git-history";
import { cn } from "@/shared/lib/cn";
import { RowButton } from "@/shared/ui";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { mostPressing, type AgentState } from "../../lib/agents-on-branches";
import { folderNameOf } from "../../lib/looked-at";
import { behindOf, type SideLevel, type SideRow } from "../../lib/side-rows";
import { CutName } from "../CutName";
import { ListLine } from "../ListLine";
import { PLACE_GLYPH, SECTION_GLYPH } from "./place-glyph";
import { BESIDE, COUNT_SEAT, INK, LINE, LINE_OPEN, LINE_REST, LINE_STILL, MARK_SEAT } from "./side-class";

/** How much of its end a name cut in the middle keeps. */
const KEPT_END = 10;
/** An agent's state on a branch: colour never says alone that it waits. */
function AgentMark({ state }: { state: AgentState }) {
  const t = useTranslations("atlasGit.agent.row");
  return <span data-side-agent={state} className={cn(BESIDE, "pl-2", state === "waiting" ? INK.waiting : INK.plain)}>{t(state)}</span>;
}

const LEAVING = "pointer-events-none motion-safe:animate-[overlayFadeOut_var(--motion-fast)_var(--motion-ease)_both]";

/** One line of the sidebar. The open one takes the ground of the list beside it and touches it. */
export function SideLine({ isLeaving = false, row, index, top, height, isOpen, reading, past, agents, tabIndex, onFocus, onPress }: {
  /** Its part was folded, and it fades where it stood. */
  isLeaving?: boolean;
  row: SideRow;
  index: number;
  top: number;
  height: number;
  isOpen: boolean;
  reading: "ontology" | "documents" | null;
  /** Commits that the default branch does not hold, by branch; `undefined` until they are asked. */
  past: PastDefault | null | undefined;
  agents: ReadonlyMap<string, AgentState>;
  tabIndex: number;
  onFocus: (index: number) => void;
  onPress: () => void;
}) {
  const t = useTranslations("atlasGit");
  const place = { "data-row-index": index, tabIndex, onFocus: () => onFocus(index) };

  if (row.kind === "note") {
    const words = row.says === "more" ? t("side.more", { count: row.count }) : t(row.says === "noStashes" ? "side.noStashes" : "side.noMatch");
    return (
      <ListLine top={top} height={height} {...(isLeaving ? { "aria-hidden": true, inert: true } : { "data-line": row.key })} className={cn("items-center pr-5", isLeaving && LEAVING)}>
        {/* A stop of the arrows too, or the keyboard would end on a line it cannot leave. */}
        <span {...place} role={row.says === "noMatch" ? "status" : undefined} className={cn("ml-(--git-edge) min-w-0 truncate rounded-micro text-body focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]", INK.quiet)}>
          {words}
        </span>
      </ListLine>
    );
  }

  const branch = row.kind === "name" ? row.branch : null;
  const isCurrent = branch?.isCurrent === true || row.kind === "head";
  const level: SideLevel = row.kind === "name" ? row.level : row.kind === "folder" || row.kind === "submodule" || row.kind === "head" ? 1 : 0;
  const isFolding = row.kind === "section" || row.kind === "folder";

  const nameOf = (): string => {
    switch (row.kind) {
      case "place":
        return row.place.kind === "ontology" ? t(`tabs.${reading ?? "ontology"}`) : t(row.place.kind === "changes" ? "side.changes" : "side.history");
      case "section":
        return t(`side.${row.section}`);
      case "submodule":
        return row.path;
      case "head":
        return row.hash.slice(0, 7);
      default:
        return row.name;
    }
  };
  const name = nameOf();
  const wholeName = row.kind === "name" ? row.title : name;
  const title = branch !== null && branch.openIn !== null ? `${wholeName}\n${t("side.openIn", { folder: folderNameOf(branch.openIn) })}` : wholeName;

  const Chevron = isFolding && row.isOpen ? ChevronDown : ChevronRight;
  const markOf = (): ReactNode => {
    if (row.kind === "place" || row.kind === "section") {
      const Glyph = row.kind === "place" ? PLACE_GLYPH[row.place.kind] : SECTION_GLYPH[row.section];
      return <Glyph size={ICON_SIZE.md} />;
    }
    if (row.kind === "folder") return <Chevron size={ICON_SIZE.sm} />;
    return isCurrent ? <Check size={ICON_SIZE.md} /> : null;
  };

  const behind = behindOf(branch);
  const agent = branch !== null ? (agents.get(branch.name) ?? null) : row.kind === "folder" && !row.isOpen && row.branches !== null ? mostPressing(row.branches.flatMap((each) => agents.get(each.name) ?? [])) : null;
  const notInDefault = branch === null || past === undefined || past === null || branch.name === past.defaultBranch ? null : (past.commits?.[branch.name] ?? null);

  /** The right column: one number for one kind of line. */
  const endOf = (): ReactNode => {
    switch (row.kind) {
      case "place":
        return row.count === null ? null : row.count;
      case "folder":
        return row.isOpen || row.branches !== null ? null : row.count;
      case "section":
        if (row.section !== "branches") return row.isOpen ? null : row.count;
        return row.isOpen && past?.commits ? t("side.notInDefault", { branch: past.defaultBranch }) : null;
      case "submodule":
        return <span className="font-mono">{row.hash.slice(0, 7)}</span>;
      case "head":
        return null;
      case "name":
        if (row.isDropped) return t("side.dropped");
        if (row.isLeft) return t("side.left");
        return notInDefault === null ? null : <><span aria-hidden>{notInDefault}</span><span className="sr-only">{t("place.notHeld", { count: notInDefault, branch: past?.defaultBranch ?? "" })}</span></>;
    }
  };
  const end = endOf();

  const ink = isOpen || isCurrent ? INK.strong : row.kind === "folder" || row.kind === "submodule" || (row.kind === "name" && (row.isDropped || row.isLeft)) ? INK.quiet : INK.plain;
  const content = (
    <>
      <span aria-hidden className={cn("flex shrink-0 justify-end", MARK_SEAT[level], isCurrent || isOpen ? INK.strong : INK.quiet)}>{markOf()}</span>
      <span className="flex min-w-0 flex-1 items-center">
        <CutName name={name} title={title} keepEnd={KEPT_END} className={cn(row.kind === "head" && "font-mono text-label")} />
        {row.kind === "section" ? <Chevron aria-hidden size={ICON_SIZE.sm} className={cn("ml-1.5 shrink-0", INK.quiet)} /> : null}
        {row.kind === "head" ? <span className={cn(BESIDE, "pl-2", INK.quiet)}>{t("bar.noBranch")}</span> : null}
        {behind > 0 ? (
          <span className={cn(BESIDE, "pl-2", INK.plain)}><span aria-hidden data-side-behind="">{behind}↓</span><span className="sr-only">{t("bar.toPull", { count: behind })}</span></span>
        ) : null}
      </span>
      {agent === null ? null : <AgentMark state={agent} />}
      {branch !== null && past !== null ? (
        <span data-side-count="" className={cn(BESIDE, COUNT_SEAT, INK.plain)}>{end}</span>
      ) : end === null ? null : (
        <span data-side-beside="" className={cn(BESIDE, "pl-2", INK.plain)}>{end}</span>
      )}
    </>
  );
  return (
    <ListLine top={top} height={height} {...(isLeaving ? { "aria-hidden": true, inert: true } : { "data-testid": "git-side-row", "data-side": row.key, "data-line": row.key })} className={cn(isLeaving && LEAVING)}>
      {row.kind === "submodule" ? (
        <div {...place} className={cn(LINE, LINE_STILL, "flex flex-1 items-center", ink)}>{content}</div>
      ) : (
        <RowButton
          {...place}
          aria-current={isOpen ? "true" : undefined}
          aria-expanded={isFolding ? row.isOpen : undefined}
          onClick={onPress}
          className={cn(LINE, "w-auto flex-1", ink, isOpen ? LINE_OPEN : LINE_REST)}
        >
          {content}
        </RowButton>
      )}
    </ListLine>
  );
}
