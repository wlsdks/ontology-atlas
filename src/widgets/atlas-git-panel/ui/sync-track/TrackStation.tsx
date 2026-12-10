import { cn } from "@/shared/lib/cn";
import { StateMark } from "@/shared/ui/marks/state-mark";
import { markRun, type Station } from "../../model/track-model";
import { ConceptGlyph } from "../ConceptGlyph";

/** A concept named on a station, as the timeline names it. */
export interface StationConcept {
  id: string;
  label: string;
  kind: string;
  recent: boolean;
  stale: boolean;
}

/** Marks drawn below 1280 and from 1280; the rest fold into `+N`. */
const MARK_CAP_NARROW = 3;
const MARK_CAP_WIDE = 6;

/**
 * One place work stands: its count drawn as state marks, the number, what it is and where it
 * is, and from 1400 the concepts it holds. A press moves focus to that stretch of the timeline.
 */
export function TrackStation({
  station,
  word,
  state,
  accessibleName,
  concepts,
  conceptSlots,
  current,
  controls,
  onPress,
}: {
  station: Station;
  word: string;
  state: string;
  accessibleName: string;
  concepts: readonly StationConcept[];
  conceptSlots: number;
  /** The selection on the right sits in this station's stretch. */
  current: boolean;
  /** The timeline section this station's press moves to; absent while the timeline draws none. */
  controls: string | undefined;
  onPress: () => void;
}) {
  const shownConcepts = concepts.slice(0, conceptSlots);
  const moreConcepts = concepts.length - shownConcepts.length;
  const count = station.count === null ? "–" : `${station.count}${station.atLeast ? "+" : ""}`;
  return (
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
        "relative z-[1] grid h-[46px] flex-none grid-cols-[auto_auto] grid-rows-[auto_auto] items-center gap-x-2.5 rounded-[var(--radius-card)] bg-[color:var(--color-canvas)] pr-3 pl-2.5 text-left transition-colors duration-[var(--motion-base)] ease-[var(--motion-ease)] hover:bg-[linear-gradient(var(--color-overlay-1),var(--color-overlay-1)),linear-gradient(var(--color-canvas),var(--color-canvas))]",
        "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-accent)]",
        current && "bg-[linear-gradient(var(--color-overlay-2),var(--color-overlay-2)),linear-gradient(var(--color-canvas),var(--color-canvas))]",
        shownConcepts.length > 0 && "min-[1400px]:grid-cols-[auto_auto_auto]",
      )}
    >
      <StationMarks station={station} />
      <span className="flex items-baseline gap-1.5 whitespace-nowrap">
        <span
          key={count}
          className={cn(
            "motion-swap-in font-mono text-title leading-[20px] font-[var(--font-weight-emphasis)] tabular-nums",
            station.zero ? "text-[color:var(--color-text-quaternary)]" : "text-[color:var(--color-text-primary)]",
          )}
        >
          {count}
        </span>
        <span
          className={cn(
            "text-body font-[var(--font-weight-signature)]",
            station.zero ? "text-[color:var(--color-text-quaternary)]" : "text-[color:var(--color-text-secondary)]",
          )}
        >
          {word}
        </span>
      </span>
      <span className="col-start-2 text-label leading-label whitespace-nowrap text-[color:var(--color-text-tertiary)]">{state}</span>
      {shownConcepts.length > 0 ? (
        <span
          aria-hidden
          className="col-start-3 row-span-2 row-start-1 ml-0.5 hidden h-[26px] items-center gap-2.5 border-l border-[color:var(--color-border-soft)] pl-3 text-body whitespace-nowrap text-[color:var(--color-text-secondary)] min-[1400px]:flex"
        >
          {shownConcepts.map((concept) => (
            <span key={concept.id} className="inline-flex items-center gap-1.5">
              <ConceptGlyph kind={concept.kind} size={12} recent={concept.recent} stale={concept.stale} />
              {concept.label}
            </span>
          ))}
          {moreConcepts > 0 ? <span className="text-[color:var(--color-text-quaternary)]">+{moreConcepts}</span> : null}
        </span>
      ) : null}
    </button>
  );
}

function StationMarks({ station }: { station: Station }) {
  if (station.zero) {
    return (
      <span aria-hidden className="row-span-2 inline-flex items-center">
        <StateMark shape="zero" />
      </span>
    );
  }
  const wide = markRun(station.count, MARK_CAP_WIDE);
  const narrow = markRun(station.count, MARK_CAP_NARROW);
  if (wide.shown === 0) return <span aria-hidden className="row-span-2" />;
  return (
    <span aria-hidden className="row-span-2 inline-flex items-center gap-[3px]">
      {Array.from({ length: wide.shown }, (_, index) => (
        <StateMark
          key={index}
          shape={station.shape}
          className={index >= MARK_CAP_NARROW ? "max-xl:hidden" : undefined}
        />
      ))}
      {narrow.overflow > 0 ? (
        <span className="font-mono text-caption text-[color:var(--color-text-tertiary)] xl:hidden">+{narrow.overflow}</span>
      ) : null}
      {wide.overflow > 0 ? (
        <span className="font-mono text-caption text-[color:var(--color-text-tertiary)] max-xl:hidden">+{wide.overflow}</span>
      ) : null}
    </span>
  );
}
