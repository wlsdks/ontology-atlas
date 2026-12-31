import { useTranslations } from "use-intl";

import { useTicketsAbout } from "@/shared/lib/tickets/use-tickets";
import type { TicketsAbout } from "@/shared/lib/tickets/tickets-about";
import { useRowDisclosure } from "@/shared/lib/list-rows/use-row-disclosure";
import { useHeldValue } from "@/shared/lib/render-timing/use-presence";
import { AtlasIcon } from "@/shared/ui/atlas-icon/atlas-icon";
import { controlClass } from "@/shared/ui";
import { Link } from "@/shared/ui/routing/link";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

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
const LINE = "-mx-2 flex";
const PAD = "px-[var(--map-panel-pad)]";

/** The tickets link's own answer: none is told as nothing, never as a zero. */
type Tickets = Extract<TicketsAbout, { kind: "counted" | "not-counted" }> | null;

export function useTicketsLink(waysOut: ConceptWaysOut | null, isShown: boolean): Tickets {
  const about = useTicketsAbout(waysOut?.repository ?? null, waysOut?.slug ?? "", waysOut?.map ?? null, isShown);
  return about === null || about.kind === "no-place" || (about.kind === "counted" && about.count === 0) ? null : about;
}

/**
 * One line under the concept's code: why its code is so, and the tickets about it. The Wiki stands first, so
 * that the tickets, which are counted later, move nothing as they come.
 */
export function ConceptLinks({ slug, hasWiki, tickets, above }: {
  slug: string;
  hasWiki: boolean;
  tickets: Tickets;
  /** What the line stands under: the code's row, the note below that row, or nothing. */
  above: "row" | "note" | null;
}) {
  const t = useTranslations("conceptPanel.links");
  const room = above === "note" ? "pt-1" : above === null ? "pb-3" : "";
  if (!hasWiki) return <TicketsAlone slug={slug} tickets={tickets} room={room} />;
  return (
    <div data-testid="map-detail-panel-links" className={`${PAD} ${room}`}>
      <div className={LINE}>
        <Link to="/$locale/library/" search={{ tab: "parts", part: slug }} data-testid="map-detail-panel-why" className={LINK}>
          <span className={GROUP_GLYPH_SLOT}><AtlasIcon name="wiki" size={ICON_SIZE.sm} /></span>
          <span className="whitespace-nowrap">{t("why")}</span>
        </Link>
        {tickets ? <TicketsLink slug={slug} tickets={tickets} className="motion-swap-in" /> : null}
      </div>
    </div>
  );
}

/** Where nothing stands before it, the whole line comes and goes with the answer. */
function TicketsAlone({ slug, tickets, room }: { slug: string; tickets: Tickets; room: string }) {
  const held = useHeldValue(tickets);
  const { mounted, boxRef, contentRef } = useRowDisclosure(tickets !== null);
  if (!mounted || !held) return null;
  return (
    <div ref={boxRef} className="ai-row-disclosure" data-state={tickets ? "open" : "closed"} inert={!tickets}>
      <div ref={contentRef} className="ai-row-disclosure-body">
        <div data-testid="map-detail-panel-links" className={`${PAD} ${room}`}>
          <div className={LINE}><TicketsLink slug={slug} tickets={held} /></div>
        </div>
      </div>
    </div>
  );
}

function TicketsLink({ slug, tickets, className = "" }: { slug: string; tickets: NonNullable<Tickets>; className?: string }) {
  const t = useTranslations("conceptPanel.links");
  return (
    <Link to="/$locale/tickets/" search={{ place: slug }} title={t("ticketsWhich")} data-testid="map-detail-panel-tickets" className={`${LINK} ${className}`}>
      <span className={GROUP_GLYPH_SLOT}><AtlasIcon name="ticket" size={ICON_SIZE.sm} /></span>
      <span className="whitespace-nowrap tabular-nums">{tickets.kind === "counted" ? t("tickets", { count: tickets.count }) : t("ticketsNoCount")}</span>
    </Link>
  );
}
