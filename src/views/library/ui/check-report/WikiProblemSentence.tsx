import type { useTranslations } from "use-intl";

import { controlClass } from "@/shared/ui/control-class";

import type { WikiProblemTarget, WikiProblemWhere, WikiProblemWords } from "@/features/library";

/** What this surface can open. A handler left out renders that name as plain text. */
export interface WikiProblemDoors {
  /** Opens another wiki page by slug (`wiki/payments-01`). */
  onOpenPage?: (slug: string) => void;
  /** Opens an original by folder-relative path (`sources/payments-ledger-01.html`). */
  onOpenSource?: (path: string) => void;
  /** Puts the reader at the place the finding names, when the surface can travel there. */
  onOpenPlace?: (where: WikiProblemWhere) => void;
}

type Translate = ReturnType<typeof useTranslations<"library">>;

/**
 * A name inside a sentence: `link` at `size: "lg"` so it sits on the prose's `text-body` step.
 * `inline` takes the prose line box; `px-0.5 -mx-0.5` keeps the 2px focus ring off the glyphs at no
 * cost in advance. The underline marks it as pressable rather than linter output.
 */
const INLINE_WORD = {
  shape: "link",
  size: "lg",
  tone: "accent",
  hoverInk: "strong",
  className:
    "inline text-left align-baseline whitespace-normal break-keep -mx-0.5 px-0.5 underline decoration-[color:var(--color-indigo-line-a40)] underline-offset-2 hover:decoration-[color:var(--color-indigo-accent)]",
} as const;

/**
 * A name in the sentence, pressable when this surface can open the thing it names. A page nobody wrote
 * and an original outside the folder are named but never pressable: a link to nothing teaches that
 * links here go nowhere.
 */
function TargetWord({
  target,
  doors,
  t,
}: {
  target: WikiProblemTarget;
  doors: WikiProblemDoors | undefined;
  t: Translate;
}) {
  const open = target.kind === "page" ? doors?.onOpenPage : doors?.onOpenSource;
  if (!open) return <>{target.name}</>;
  return (
    <button
      type="button"
      data-testid="library-wiki-problem-target"
      data-target-kind={target.kind}
      data-target-id={target.id}
      title={t(target.kind === "page" ? "wiki.openPage" : "wiki.openSource", { name: target.name })}
      onClick={() => open(target.id)}
      className={controlClass(INLINE_WORD)}
    >
      {target.name}
    </button>
  );
}

/** One place, pressable when this surface can travel to it. */
function OnePlace({
  where,
  doors,
  t,
}: {
  where: WikiProblemWhere;
  doors: WikiProblemDoors | undefined;
  t: Translate;
}) {
  // A line alone is not a destination on a rendered page: the reader draws paragraphs,
  // not lines. A finding whose code fixes a section has one, and that is the press.
  const open = where.section && doors?.onOpenPlace ? doors.onOpenPlace : null;
  if (!open) return <>{where.label}</>;
  return (
    <button
      type="button"
      data-testid="library-wiki-problem-place"
      title={t("wiki.goToPlace", { place: where.label })}
      onClick={() => open(where)}
      className={controlClass(INLINE_WORD)}
    >
      {where.label}
    </button>
  );
}

/**
 * Every place one row stands for. One row can be two bullets with one sentence between
 * them, and then the sentence carries both presses rather than being printed twice.
 */
function PlaceWords({
  places,
  doors,
  t,
}: {
  places: readonly WikiProblemWhere[];
  doors: WikiProblemDoors | undefined;
  t: Translate;
}) {
  return (
    <>
      {places.map((where, index) => (
        <span key={`${where.label}-${index}`}>
          {index > 0 ? ", " : ""}
          {/* After the first, a place in the same section drops the section from its own
              words: "line 19 under Facts, line 20 under Facts" says one section twice. */}
          <OnePlace
            where={
              index > 0 && where.lineLabel && where.section === places[0]!.section
                ? { ...where, label: where.lineLabel }
                : where
            }
            doors={doors}
            t={t}
          />
        </span>
      ))}
    </>
  );
}

/**
 * One finding's sentence, with each name and the place pressable. Exported because the computed check
 * report shows the same finding, and a person must meet one sentence, not two retellings.
 */
export function WikiProblemSentence({
  words,
  places,
  doors,
  t,
}: {
  words: WikiProblemWords;
  /** Overrides the sentence's own place with every place its row stands for. */
  places?: readonly WikiProblemWhere[];
  doors?: WikiProblemDoors;
  t: Translate;
}) {
  return (
    <>
      {words.segments.map((segment, index) => {
        if (segment.kind === "text") return <span key={index}>{segment.text}</span>;
        if (segment.kind === "where") {
          return (
            <PlaceWords
              key={index}
              places={places && places.length > 0 ? places : [segment.where]}
              doors={doors}
              t={t}
            />
          );
        }
        return <TargetWord key={index} target={segment.target} doors={doors} t={t} />;
      })}
    </>
  );
}
