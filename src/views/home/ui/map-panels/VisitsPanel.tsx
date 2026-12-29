import { useEffect, useState } from "react";
import { Copy, Check, MessageCircle } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { computeEditAge } from "@/shared/lib/edit-provenance/edit-age";
import { josa } from "@/shared/lib/locale-text/ko-josa";
import { useEscapeLayer } from "@/shared/lib/overlays/escape-layers";
import { holdFor, pollAgain, type CancelDelay } from "@/shared/lib/scheduling/delays";
import { Chip, IconButton, Surface } from "@/shared/ui";
import { MAP_PANEL_ROW, MapListPanel } from "@/shared/ui/surfaces/map-list-panel";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { FootprintTrailEntry } from "../../lib/trail/footprint-trail";
import { VISITS_PANEL_ID } from "../map-readouts/TopologyTrailChip";

const CLEAR_CONFIRM_RESET_MS = 4000;
const CLOCK_MS = 60_000;

export interface VisitsPanelProps {
  open: boolean;
  /** Oldest to newest; the list shows the newest first. */
  entries: readonly FootprintTrailEntry[];
  /** The concept the map had open when the list opened. */
  currentId: string | null;
  copied: boolean;
  onGo: (id: string) => void;
  onClose: () => void;
  /** Fills the chat box with the walk and sends nothing; absent where no agent can be asked. */
  onPutInChat?: () => void;
  onCopy: () => void;
  onClear: () => void;
  /** Whether the map lights the walk. */
  onLensChange: (active: boolean) => void;
  onHoverEntry: (id: string | null) => void;
}

/**
 * The walk of this session as a list over the map: each concept with the number it wears on the map,
 * where it belongs and when it was opened. Two numbers are joined only where the walk crossed a
 * relation the folder holds.
 */
export function VisitsPanel({ open, ...list }: VisitsPanelProps) {
  const { onLensChange, onHoverEntry } = list;
  // Off on unmount too, or the map stays dimmed.
  useEffect(() => {
    if (!open) return undefined;
    onLensChange(true);
    return () => {
      onLensChange(false);
      onHoverEntry(null);
    };
  }, [open, onLensChange, onHoverEntry]);
  useEscapeLayer({ open, onEscape: list.onClose });
  return (
    <Surface open={open} motion="overlay" className="pointer-events-none absolute left-[var(--topology-index-inset)] top-[var(--topology-index-top)] z-20">
      <VisitsList {...list} />
    </Surface>
  );
}

function VisitsList({ entries, currentId, copied, onGo, onClose, onPutInChat, onCopy, onClear, onHoverEntry }: Omit<VisitsPanelProps, "open" | "onLensChange">) {
  const t = useTranslations("topology.footprint");
  const tTopology = useTranslations("topology");
  const tKinds = useTranslations("kinds");
  const tAge = useTranslations("editProvenance.age");
  const now = useMinuteClock();
  // The walk cannot be rebuilt, so Clear arms first and the second press discards.
  const [clearArmed, setClearArmed] = useState(false);
  useEffect(() => (clearArmed ? holdFor(() => setClearArmed(false), CLEAR_CONFIRM_RESET_MS) : undefined), [clearArmed]);
  const newestFirst = [...entries].reverse();
  const ageOf = (at: number) => {
    const { key, count } = computeEditAge(at, now);
    return tAge(key, { count });
  };

  return (
    <MapListPanel
      id={VISITS_PANEL_ID}
      titleId="topology-visits-title"
      title={t("heading")}
      line={t("summary", { count: entries.length })}
      closeLabel={tTopology("controls.close")}
      onClose={onClose}
      data-testid="topology-visits-panel"
      footer={
        <div className="flex items-center gap-1.5 px-2.5 py-2">
          {onPutInChat ? (
            <Chip size="md" hoverInk="strong" hoverSurface="lift" data-testid="topology-visits-to-chat" onClick={onPutInChat} className="h-7 shrink-0 gap-1.5 rounded-chip whitespace-nowrap">
              <MessageCircle size={ICON_SIZE.md} aria-hidden />
              {t("toChat")}
            </Chip>
          ) : null}
          <IconButton
            label={copied ? t("copyCopiedAriaLabel") : t("copyAriaLabel")}
            title={copied ? t("copyCopiedAriaLabel") : t("copyAriaLabel")}
            hoverInk="strong"
            hoverSurface="lift"
            data-testid="topology-trail-copy-packet"
            onClick={onCopy}
            className="size-7 shrink-0 rounded-chip border border-[color:var(--color-border-soft)]"
          >
            {copied ? <Check size={ICON_SIZE.md} aria-hidden /> : <Copy size={ICON_SIZE.md} aria-hidden />}
          </IconButton>
          <Chip
            size="md"
            tone={clearArmed ? "strong" : "muted"}
            hoverInk="strong"
            hoverSurface="lift"
            data-testid="topology-trail-clear-footer"
            onClick={() => {
              if (clearArmed) onClear();
              setClearArmed(!clearArmed);
            }}
            className={cn("ml-auto h-7 min-w-0 rounded-chip", !clearArmed && "border-transparent")}
          >
            <span className="truncate">{clearArmed ? t("clearConfirmLabel") : t("clearLabel")}</span>
          </Chip>
        </div>
      }
    >
      <ol className="flex flex-col border-t border-[color:var(--map-panel-zone-divider)] px-[var(--map-panel-pad)] py-2">
        {newestFirst.map((entry, index) => {
          const isHere = index === 0 && entry.id === currentId;
          const isLast = index === newestFirst.length - 1;
          return (
            <li key={entry.id} className="relative" onMouseEnter={() => onHoverEntry(entry.id)} onMouseLeave={() => onHoverEntry(null)} onFocus={() => onHoverEntry(entry.id)} onBlur={() => onHoverEntry(null)}>
              <button
                type="button"
                data-testid="topology-trail-row"
                data-step={entry.step}
                aria-current={isHere ? "true" : undefined}
                aria-label={t("rowAriaLabel", { title: entry.title, josa: josa(entry.title, "direction") })}
                onClick={() => onGo(entry.id)}
                className={cn(MAP_PANEL_ROW, "h-11")}
              >
                <span
                  aria-hidden
                  data-testid="topology-trail-step"
                  className={cn(
                    "flex size-[18px] shrink-0 items-center justify-center rounded-micro border font-mono text-label font-[var(--font-weight-strong)] tabular-nums",
                    index === 0 ? "border-[color:var(--color-footprint-trail-star)] bg-[color:var(--color-footprint-trail-star)] text-[color:var(--map-panel-surface)]" : "border-[color:var(--map-panel-text-tertiary)] text-[color:var(--color-footprint-trail-star)]",
                  )}
                >
                  {entry.step}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-body text-[color:var(--map-panel-text-primary)]">{entry.title}</span>
                  <span className="truncate text-caption text-[color:var(--map-panel-text-tertiary)]">{entry.domain ?? tKinds(entry.kind)}</span>
                </span>
                <span
                  data-testid="topology-trail-when"
                  className={cn("shrink-0 text-label tabular-nums", isHere ? "text-[color:var(--map-panel-text-primary)]" : "text-[color:var(--map-panel-text-secondary)]")}
                >
                  {isHere ? t("currentLabel") : ageOf(entry.at)}
                </span>
              </button>
              {/* From this number's foot to the head of the one it was reached from. */}
              {entry.joinsPrevious && !isLast ? (
                <span aria-hidden data-testid="topology-trail-link" className="pointer-events-none absolute left-2 top-[31px] z-10 h-[26px] w-0.5 bg-[color:var(--color-footprint-trail-star)]" />
              ) : null}
            </li>
          );
        })}
      </ol>
    </MapListPanel>
  );
}

/** The time now, read again every minute. */
function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let cancel: CancelDelay;
    const wait = () => {
      cancel = pollAgain(() => {
        setNow(Date.now());
        wait();
      }, CLOCK_MS);
    };
    wait();
    return () => cancel();
  }, []);
  return now;
}
