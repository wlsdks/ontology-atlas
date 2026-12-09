import { cn } from "@/shared/lib/cn";
import type { CopyTranslate } from "../../lib/translator";
import { ConceptGlyph } from "../ConceptGlyph";

/**
 * The two glyph cues no label names, once, under the track: the recent stroke, and the amber
 * corner only while some drawn concept carries it. The state shapes need no key: every station
 * and timeline section names its shape in words beside it.
 */
export function TrackLegend({ t, showStale, className }: { t: CopyTranslate; showStale: boolean; className: string }) {
  return (
    <p
      aria-hidden
      data-testid="git-track-legend"
      className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 text-caption leading-caption text-[color:var(--color-text-quaternary)]", className)}
    >
      <span className="inline-flex items-center gap-1.5">
        <ConceptGlyph kind="domain" size={12} recent />
        {t("track.legend.recent")}
      </span>
      {showStale ? (
        <span className="inline-flex items-center gap-1.5">
          <ConceptGlyph kind="domain" size={12} stale />
          {t("track.legend.stale")}
        </span>
      ) : null}
    </p>
  );
}
