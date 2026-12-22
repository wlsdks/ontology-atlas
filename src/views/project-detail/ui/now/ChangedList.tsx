import { useId } from "react";
import { useTranslations } from "use-intl";
import { Link } from "@/shared/ui/routing/link";
import { topologyFocusAddress } from "@/entities/project";
import { OntologyMapKindGlyph } from "@/shared/ui";
import { controlClass } from "@/shared/ui/control-class";
import { cn } from "@/shared/lib/cn";
import type { ProjectChanged } from "../../model/project-changed";
import { SectionHeader, useAgeWords } from "./now-parts";

const ROWS_SHOWN = 8;

/**
 * What changed in the recent lens's window, newest first; a day is written once, on its first row.
 * The map beside it draws no second mark for them, and pointing a row lights its tile.
 */
export function ChangedList({
  changed,
  windowDays,
  reading,
  linkedId,
  onLink,
}: {
  changed: ProjectChanged;
  windowDays: number;
  reading: boolean;
  linkedId: string | null;
  onLink: (conceptId: string | null) => void;
}) {
  const t = useTranslations("projectPages.detail");
  const tIndex = useTranslations("topology.index");
  const opensId = useId();
  const visible = changed.rows.slice(0, ROWS_SHOWN);
  const ageOf = useAgeWords();
  return (
    <section data-testid="project-detail-changed" aria-labelledby="project-detail-changed-title" aria-busy={reading} className="min-w-0">
      <span id={opensId} hidden>
        {t("rowOpensMap")}
      </span>
      <SectionHeader
        id="project-detail-changed-title"
        testId="project-detail-changed-heading"
        title={t("legendRecent", { days: windowDays })}
        count={reading ? "…" : changed.total}
        door={
          <Link
            to="/$locale/topology/"
            search={{ recent: "auto" }}
            data-testid="project-detail-changed-map-link"
            className={controlClass({ shape: "link", tone: "accent", className: "touch-hit-expand text-label" })}
          >
            {t("changedViewOnMap")}
          </Link>
        }
      />
      {!reading && visible.length === 0 ? (
        <p data-testid="project-detail-changed-empty" className="mt-2 text-body leading-body text-[color:var(--color-text-secondary)]">
          {tIndex("recentEmptyHint", { days: windowDays })}
        </p>
      ) : visible.length > 0 ? (
        <ul data-testid="project-detail-changed-rows" className="mt-2 flex flex-col">
          {visible.map((row, index) => (
            <li key={row.id} className="min-w-0">
              <Link
                {...topologyFocusAddress(row.id)}
                data-testid="project-detail-changed-row"
                title={row.name}
                aria-label={`${row.name}, ${ageOf(row.agoDays)}`}
                aria-describedby={opensId}
                onPointerEnter={() => onLink(row.id)}
                onPointerLeave={() => onLink(null)}
                onFocus={() => onLink(row.id)}
                onBlur={() => onLink(null)}
                className={cn(
                  "flex h-7 min-w-0 items-center gap-[7px] rounded-chip px-1.5 text-body leading-body transition-colors hover:bg-[color:var(--color-overlay-2)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]",
                  linkedId === row.id && "bg-[color:var(--color-overlay-2)]",
                )}
              >
                <OntologyMapKindGlyph kind={row.kind} size={row.kind === "element" ? 11 : 12} tone="recent" />
                <span className="min-w-0 flex-1 truncate text-[color:var(--color-text-primary)]">{row.name}</span>{" "}
                {row.agoDays !== visible[index - 1]?.agoDays ? (
                  <span data-testid="project-detail-changed-age" className="shrink-0 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">
                    {ageOf(row.agoDays)}
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
