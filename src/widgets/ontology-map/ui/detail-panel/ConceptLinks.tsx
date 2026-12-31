import type { ReactNode } from "react";
import { useTranslations } from "use-intl";

import { useTicketsAbout } from "@/shared/lib/tickets/use-tickets";
import type { TicketsAbout } from "@/shared/lib/tickets/tickets-about";
import { useHeldValue } from "@/shared/lib/render-timing/use-presence";
import { AtlasIcon } from "@/shared/ui/atlas-icon/atlas-icon";
import { controlClass } from "@/shared/ui";
import { Link } from "@/shared/ui/routing/link";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { quietStepClass } from "./PanelFooter";
import { GROUP_GLYPH_SLOT } from "./RelationGroupShell";
import type { ConceptWaysOut } from "./detail-panel-props";

const LINK = controlClass({
  shape: "row",
  size: "sm",
  scope: "panel",
  tone: "secondary",
  hoverSurface: "lift",
  hoverInk: "strong",
  className: "w-auto shrink-0",
});

/** The tickets link's own answer: none is told as nothing, never as a zero. */
type Tickets = Extract<TicketsAbout, { kind: "counted" | "not-counted" }> | null;

export function useTicketsLink(waysOut: ConceptWaysOut | null, isShown: boolean): Tickets {
  const about = useTicketsAbout(waysOut?.repository ?? null, waysOut?.slug ?? "", waysOut?.map ?? null, isShown);
  const tickets = about === null || about.kind === "no-place" || (about.kind === "counted" && about.count === 0) ? null : about;
  // Nothing is read for a panel that leaves, and it leaves with the words it stood with.
  const stood = useHeldValue(isShown ? { tickets } : null, isShown ? JSON.stringify(tickets) : null);
  return stood?.tickets ?? null;
}

/**
 * One line under a capability's code: why its code is so, and the tickets about it. The Wiki stands first, so
 * that the tickets, which are counted later, move nothing as they come.
 */
export function ConceptLinks({ slug, tickets, isBelowNote }: {
  slug: string;
  tickets: Tickets;
  /** Below the note of the code's row, and not the row itself. */
  isBelowNote: boolean;
}) {
  const t = useTranslations("conceptPanel.links");
  return (
    <div data-testid="map-detail-panel-links" className={`px-[var(--map-panel-pad)] ${isBelowNote ? "pt-1" : ""}`}>
      <div className="-mx-2 flex">
        <Link to="/$locale/library/" search={{ tab: "parts", part: slug }} data-testid="map-detail-panel-why" className={LINK}>
          <span className={GROUP_GLYPH_SLOT}><AtlasIcon name="wiki" size={ICON_SIZE.sm} /></span>
          <span className="whitespace-nowrap">{t("why")}</span>
        </Link>
        {tickets ? (
          <TicketsLink slug={slug} tickets={tickets} className={`${LINK} motion-swap-in`}>
            <span className={GROUP_GLYPH_SLOT}><AtlasIcon name="ticket" size={ICON_SIZE.sm} /></span>
          </TicketsLink>
        ) : null}
      </div>
    </div>
  );
}

/** The tickets of a concept without a page in the Wiki, at the left end of the panel's footer. */
export function TicketsInFooter({ slug, tickets }: { slug: string; tickets: NonNullable<Tickets> }) {
  return (
    // As wide as nothing, so that the footer never takes a second line for it; its words stand on the panel's edge.
    <span className="-ml-2.25 flex w-0">
      <TicketsLink slug={slug} tickets={tickets} className={quietStepClass("motion-swap-in")} />
    </span>
  );
}

function TicketsLink({ slug, tickets, className, children }: { slug: string; tickets: NonNullable<Tickets>; className: string; children?: ReactNode }) {
  const t = useTranslations("conceptPanel.links");
  return (
    <Link to="/$locale/tickets/" search={{ place: slug }} title={t("ticketsWhich")} data-testid="map-detail-panel-tickets" className={className}>
      {children}
      <span className="whitespace-nowrap tabular-nums">{tickets.kind === "counted" ? t("tickets", { count: tickets.count }) : t("ticketsNoCount")}</span>
    </Link>
  );
}
