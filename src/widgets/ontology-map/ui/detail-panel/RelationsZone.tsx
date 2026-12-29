import {
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "use-intl";
import { RowButton } from "@/shared/ui";
import type { ConceptReach, ReachRow } from "../../model/concept-reach";
import { OntologyMapEdgeHoverCard } from "../OntologyMapEdgeHoverCard";
import { ConnectionGroup, type ReachListRow, type ReachRowHandlers } from "./ConnectionGroup";
import { holderOf, reasonsByRelation, type ConnectionGroupsView } from "./map-datasheet";
import { RelationGroupShell } from "./RelationGroupShell";
import type { OntologyMapDetailPanelLabels, OntologyMapDetailPanelProps } from "./detail-panel-props";
import { afterRest, type CancelDelay } from "@/shared/lib/scheduling/delays";

/** How long the pointer rests on a row before its reason shows, so a pass over the list stays quiet. */
const REASON_REST_MS = 150;
/** The hover card's own gap from its anchor (`OntologyMapEdgeHoverCard`), cancelled so the card sits level with the row. */
const CARD_ANCHOR_OFFSET_PX = 14;
const NAVIGATION_KEYS = new Set(["ArrowDown", "ArrowUp", "Home", "End"]);

/** A list whose "show more" row is open. */
type ListKey = "needs" | "neededBy" | "describes";

interface PointedRow {
  row: ReachListRow;
  heading: string;
  x: number;
  y: number;
}

/** The concept kinds whose lines the map draws in the selection's own ink. */
const DRAWN_REACH_KINDS = new Set(["capability", "domain", "element"]);
const CONTAINED_KINDS: Readonly<Record<string, ReadonlySet<string>>> = {
  capability: new Set(["element"]),
  domain: new Set(["capability", "element"]),
  project: new Set(["domain"]),
};

function uniqueById(rows: readonly ReachListRow[]): ReachListRow[] {
  const seen = new Set<string>();
  return rows.filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true)));
}

/**
 * The compact panel's relations: what the concept needs and what needs it, counted as the map's
 * count line counts them, then one line counting the other links and what it contains, whose rows
 * live in full detail. A reason shows only for the row pointed at, in the edge hover card.
 */
export function RelationsZone({
  kind,
  reach,
  groups,
  labels,
  onSelectConnection,
  onHoverConnection,
  onOpenFullDetail,
}: {
  kind: string;
  reach: ConceptReach | null;
  groups: ConnectionGroupsView;
  labels: OntologyMapDetailPanelLabels;
  onSelectConnection: OntologyMapDetailPanelProps["onSelectConnection"];
  onHoverConnection: OntologyMapDetailPanelProps["onHoverConnection"];
  onOpenFullDetail: OntologyMapDetailPanelProps["onOpenFullDetail"];
}) {
  const t = useTranslations("conceptReach");
  const tDial = useTranslations("mapDial");
  const tReview = useTranslations("analysisWorkbench");
  const zoneRef = useRef<HTMLDivElement | null>(null);
  const restTimer = useRef<CancelDelay | null>(null);
  const descriptionPrefix = useId();
  const [openLists, setOpenLists] = useState<ReadonlySet<ListKey>>(() => new Set());
  const [pointed, setPointed] = useState<PointedRow | null>(null);
  const [tabStopId, setTabStopId] = useState<string | null>(null);

  const reasons = useMemo(() => reasonsByRelation(groups), [groups]);
  const drawn = DRAWN_REACH_KINDS.has(kind);
  const toRow = useCallback(
    (r: ReachRow): ReachListRow => {
      if (r.links !== null) return { id: r.id, label: r.label, kind: r.kind, links: r.links };
      const reason = r.line === "needs" ? reasons.get(`out:${r.id}`) : reasons.get(`in:${r.id}`);
      return { id: r.id, label: r.label, kind: r.kind, reason: reason ?? null };
    },
    [reasons],
  );
  const needs = useMemo(() => reach?.needs.map(toRow) ?? [], [reach, toRow]);
  const neededBy = useMemo(() => reach?.neededBy.map(toRow) ?? [], [reach, toRow]);
  const otherCount = reach?.other.length ?? 0;
  const containedKinds = useMemo(() => {
    const kinds = CONTAINED_KINDS[kind];
    const rows = kinds ? (groups.contains.allRows ?? groups.contains.rows).filter((row) => kinds.has(row.kind)) : [];
    return rows.map((row) => row.kind);
  }, [groups, kind]);
  const described = useMemo(() => {
    if (kind !== "document") return [];
    const views = [groups.dependsOn, groups.usedBy, groups.related, groups.contains, groups.belongsTo];
    return uniqueById(views.flatMap((view) => (view.allRows ?? view.rows).map((row) => ({ id: row.id, label: row.title, kind: row.kind }))));
  }, [groups, kind]);

  const holder = useMemo(() => holderOf(groups), [groups]);

  const firstRowId = needs[0]?.id ?? neededBy[0]?.id ?? described[0]?.id ?? null;
  const activeTabStop = tabStopId ?? firstRowId;

  const clearRest = () => {
    restTimer.current?.();
    restTimer.current = null;
  };
  useEffect(() => clearRest, []);

  const headingOf = (row: ReachListRow): string => (needs.includes(row) ? t("needs") : t("neededBy"));
  const pointAt = (row: ReachListRow, button: HTMLButtonElement) => {
    // The row can leave while the pointer rests: a card for it would stand at the window's corner.
    if (!row.reason || !button.isConnected) return;
    const panel = button.closest('[data-testid="map-detail-panel"]') ?? button;
    const rowBox = button.getBoundingClientRect();
    setPointed({
      row,
      heading: headingOf(row),
      x: panel.getBoundingClientRect().left,
      y: rowBox.top - CARD_ANCHOR_OFFSET_PX,
    });
  };

  const handlers: ReachRowHandlers = {
    onSelect: onSelectConnection,
    onPointerEnter: (row, event: PointerEvent<HTMLButtonElement>) => {
      onHoverConnection?.(row.id);
      clearRest();
      const button = event.currentTarget;
      restTimer.current = afterRest(() => pointAt(row, button), REASON_REST_MS);
    },
    onPointerLeave: () => {
      clearRest();
      onHoverConnection?.(null);
      setPointed(null);
    },
    onFocus: (row, event: FocusEvent<HTMLButtonElement>) => {
      setTabStopId(row.id);
      onHoverConnection?.(row.id);
      pointAt(row, event.currentTarget);
    },
    onBlur: () => {
      onHoverConnection?.(null);
      setPointed(null);
    },
    onKeyDown: (_row, event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === "Escape" && pointed) {
        event.preventDefault();
        event.stopPropagation();
        setPointed(null);
        return;
      }
      if (!NAVIGATION_KEYS.has(event.key) || !zoneRef.current) return;
      const rows = Array.from(zoneRef.current.querySelectorAll<HTMLButtonElement>("[data-reach-row]"));
      const at = rows.indexOf(event.currentTarget);
      const next =
        event.key === "Home" ? 0
        : event.key === "End" ? rows.length - 1
        : Math.min(rows.length - 1, Math.max(0, at + (event.key === "ArrowDown" ? 1 : -1)));
      event.preventDefault();
      rows[next]?.focus();
    },
    tabStopId: activeTabStop,
    reasonId: (row) => `${descriptionPrefix}-${row.id}`,
  };
  const listLabels = {
    noReason: tReview("rationaleMissingShort"),
    showMore: (count: number) => t("showMore", { count }),
    showFewer: t("showFewer"),
    domainLinks: labels.domainLinks,
  };
  const toggle = (key: ListKey) =>
    setOpenLists((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const list = (key: ListKey, rows: readonly ReachListRow[]) => (
    <ConnectionGroup
      groupKey={key}
      rows={rows}
      open={openLists.has(key)}
      onToggle={() => toggle(key)}
      labels={listLabels}
      handlers={handlers}
    />
  );
  const group = (key: "needs" | "neededBy", rows: readonly ReachListRow[]) => (
    <RelationGroupShell groupKey={key} sample={drawn ? key : null} label={t(key)} count={rows.length}>
      {list(key, rows)}
    </RelationGroupShell>
  );
  const pointedReason = pointed && [...needs, ...neededBy].some((row) => row.id === pointed.row.id) ? pointed.row.reason : null;
  const reachShown = needs.length > 0 || neededBy.length > 0;
  const domainUnits = kind === "domain" ? reach?.domainUnits ?? null : null;
  const containsText =
    domainUnits && domainUnits.capabilities + domainUnits.elements > 0 ? tDial("units", domainUnits)
    : containedKinds.length === 0 ? null
    : kind === "domain"
      ? tDial("units", {
          capabilities: containedKinds.filter((k) => k === "capability").length,
          elements: containedKinds.filter((k) => k === "element").length,
        })
    : kind === "project" ? t("domains", { count: containedKinds.length })
    : t("elements", { count: containedKinds.length });
  const countsText = [otherCount > 0 ? t("otherLinks", { count: otherCount }) : null, containsText]
    .filter((part): part is string => part !== null)
    .join(" · ");
  const counted = countsText !== "";

  const holderLine = holder && kind !== "document" ? (
    <RowButton
      size="sm"
      data-testid="map-detail-panel-inside"
      onClick={() => onSelectConnection(holder.id)}
      onPointerEnter={() => onHoverConnection?.(holder.id)}
      onPointerLeave={() => onHoverConnection?.(null)}
      className="-mx-2 w-auto rounded-chip text-[color:var(--map-panel-text-secondary)] hover:bg-[color:var(--map-panel-row-hover)] hover:text-[color:var(--map-panel-text-primary)] active:bg-[color:var(--map-panel-row-active)]"
    >
      <span className="min-w-0 flex-1 truncate text-body">{t(`inside.${holder.kind}`, { name: holder.title })}</span>
    </RowButton>
  ) : null;
  const related = reachShown || otherCount > 0 || described.length > 0;

  if (!holderLine && !counted && !related) {
    return (
      <div className="px-[var(--map-panel-pad)] py-3">
        <span className="text-label text-[color:var(--map-panel-text-tertiary)]">{labels.noConnections}</span>
      </div>
    );
  }

  return (
    <div ref={zoneRef} data-reach-zone="" className="flex flex-col">
      {holderLine ? (
        <div className={`flex flex-col px-[var(--map-panel-pad)] ${related ? "pt-2" : "py-2"}`}>
          {holderLine}
          {related ? null : (
            <p data-testid="map-detail-panel-no-others" className="text-label leading-label text-[color:var(--map-panel-text-tertiary)]">{t("noOthers")}</p>
          )}
        </div>
      ) : null}
      {reachShown || described.length > 0 ? (
        <div className={`flex flex-col gap-2 px-[var(--map-panel-pad)] pb-3 ${holderLine ? "pt-2" : "pt-3"}`}>
          {reachShown ? (
            <>
              {group("needs", needs)}
              {group("neededBy", neededBy)}
            </>
          ) : null}
          {described.length > 0 ? (
            <RelationGroupShell groupKey="describes" sample={null} label={t("describes")} count={described.length}>
              {list("describes", described)}
            </RelationGroupShell>
          ) : null}
        </div>
      ) : null}
      {counted ? (
        <div
          data-reach-counts=""
          data-reach-other-count={otherCount}
          data-reach-contains-count={containedKinds.length}
          className={`flex px-[var(--map-panel-pad)] py-1.5 ${holderLine || reachShown || described.length > 0 ? "border-t border-[color:var(--map-panel-zone-divider)]" : ""}`}
        >
          {onOpenFullDetail ? (
            <RowButton
              size="sm"
              data-testid="map-detail-panel-reach-counts"
              aria-label={`${countsText} · ${labels.openFullDetail}`}
              onClick={onOpenFullDetail}
              className="-mx-2 w-auto flex-1 rounded-chip text-[color:var(--map-panel-text-tertiary)] hover:bg-[color:var(--map-panel-row-hover)] hover:text-[color:var(--map-panel-text-primary)] active:bg-[color:var(--map-panel-row-active)]"
            >
              <span className="min-w-0 flex-1 truncate text-body">{countsText}</span>
            </RowButton>
          ) : (
            <p data-testid="map-detail-panel-reach-counts" className="flex min-h-7 min-w-0 flex-1 items-center truncate text-body text-[color:var(--map-panel-text-tertiary)]">
              {countsText}
            </p>
          )}
        </div>
      ) : null}
      {pointed && pointedReason && typeof document !== "undefined"
        ? createPortal(
            <OntologyMapEdgeHoverCard
              sentence={pointed.row.label}
              typeLabel={pointed.heading}
              why={pointedReason}
              x={pointed.x}
              y={pointed.y}
            />,
            document.body,
          )
        : null}
    </div>
  );
}
