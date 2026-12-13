import { useId } from "react";
import { useTranslations } from "use-intl";
import { Link } from "@/shared/ui/routing/link";
import { topologyFocusAddress } from "@/entities/project";
import { OntologyMapKindGlyph } from "@/shared/ui";
import { controlClass } from "@/shared/ui/control-class";
import { cn } from "@/shared/lib/cn";
import type { ProjectChanged } from "../../model/project-changed";
import { axisPercent } from "../../model/drift-track";
import { AXIS_ROW_CLASS, SectionHeader, TICK_RECENT, TRACK_ROW_CLASS, Tick, Track } from "./now-parts";

/**
 * What changed in the recent lens's window, one teal dot per concept on a shared time axis; the map
 * beside it draws no second mark for them, and pointing a row lights its tile.
 */
export function ChangedDots({
  changed,
  windowDays,
  reading,
  slots,
  linkedId,
  onLink,
}: {
  changed: ProjectChanged;
  windowDays: number;
  reading: boolean;
  slots: number;
  linkedId: string | null;
  onLink: (conceptId: string | null) => void;
}) {
  const t = useTranslations("projectPages.detail");
  const tIndex = useTranslations("topology.index");
  const tAge = useTranslations("editProvenance.age");
  const opensId = useId();
  const visible = changed.rows.slice(0, slots);
  const ageOf = (days: number) => (days === 0 ? t("changedToday") : days === 1 ? tAge("yesterday") : tAge("daysAgo", { count: days }));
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
        <>
          <div aria-hidden className={cn(AXIS_ROW_CLASS, "pl-[var(--namew)]")}>
            <span>{t("changedAxisStart", { days: windowDays })}</span>
            <span>{t("changedToday")}</span>
          </div>
          <ul data-testid="project-detail-changed-rows" className="flex flex-col">
            {visible.map((row) => (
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
                  className={cn(TRACK_ROW_CLASS, linkedId === row.id && "bg-[color:var(--color-overlay-2)]")}
                >
                  <span className="flex min-w-0 items-center gap-[7px] px-1.5 text-body leading-body">
                    <OntologyMapKindGlyph kind={row.kind} size={row.kind === "element" ? 11 : 12} tone="recent" />
                    <span className="min-w-0 truncate text-[color:var(--color-text-primary)]">{row.name}</span>
                  </span>
                  <Track>
                    <Tick percent={axisPercent(row.agoDays, windowDays)} className={TICK_RECENT} />
                  </Track>
                </Link>
              </li>
            ))}
          </ul>
          {changed.total > visible.length ? (
            <p className="px-1.5 py-1 text-label leading-label text-[color:var(--color-text-quaternary)]">{t("changedMore", { count: changed.total - visible.length })}</p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
