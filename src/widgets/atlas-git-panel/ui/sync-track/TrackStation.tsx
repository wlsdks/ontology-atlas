import { cn } from "@/shared/lib/cn";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { StateMark } from "@/shared/ui/marks/state-mark";
import type { Station } from "../../model/track-model";

/**
 * One place work stands, on one line: a state mark while something stands here, the count and
 * what it counts. Where it is sits in the accessible name and the tooltip; a press moves focus
 * to that stretch of the timeline.
 */
export function TrackStation({
  station,
  word,
  state,
  accessibleName,
  current,
  controls,
  onPress,
}: {
  station: Station;
  word: string;
  state: string;
  accessibleName: string;
  /** The selection on the right sits in this station's stretch. */
  current: boolean;
  /** The timeline section this station's press moves to; absent while the timeline draws none. */
  controls: string | undefined;
  onPress: () => void;
}) {
  const known = station.count !== null;
  const count = `${station.count ?? ""}${station.atLeast ? "+" : ""}`;
  const quiet = station.zero || !known;
  return (
    <Tooltip side="bottom" panelClassName="pointer-events-none" content={state}>
      <button
        type="button"
        data-testid={`git-track-station-${station.id}`}
        data-zero={station.zero ? "true" : undefined}
        aria-label={accessibleName}
        aria-controls={controls}
        aria-current={current ? "true" : undefined}
        onClick={onPress}
        className={cn(
          // No border: the station is a fact on the lane, the buttons beside it are the actions. The
          // canvas fill only cuts the lane line behind the words.
          "atlas-touch-floor relative z-[1] inline-flex h-8 flex-none items-center gap-[7px] rounded-[var(--radius-chip)] bg-[color:var(--color-canvas)] px-2 whitespace-nowrap transition-colors duration-[var(--motion-base)] ease-[var(--motion-ease)] hover:bg-[linear-gradient(var(--color-overlay-1),var(--color-overlay-1)),linear-gradient(var(--color-canvas),var(--color-canvas))]",
          "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-accent)]",
        )}
      >
        {known && !station.zero ? <StateMark shape={station.shape} /> : null}
        {known ? (
          <span
            key={count}
            className={cn(
              "motion-swap-in font-mono text-title leading-[20px] font-[var(--font-weight-emphasis)] tabular-nums",
              quiet ? "text-[color:var(--color-text-tertiary)]" : "text-[color:var(--color-text-primary)]",
            )}
          >
            {count}
          </span>
        ) : null}
        <span
          className={cn(
            "text-body font-[var(--font-weight-signature)]",
            quiet ? "text-[color:var(--color-text-tertiary)]" : "text-[color:var(--color-text-secondary)]",
          )}
        >
          {known ? word : state}
        </span>
      </button>
    </Tooltip>
  );
}
