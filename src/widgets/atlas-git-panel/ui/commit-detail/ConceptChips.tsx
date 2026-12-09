import { cn } from "@/shared/lib/cn";
import { useRovingRadioGroup } from "@/shared/lib/keyboard/use-roving-radio-group";
import { OntologyMapKindGlyph } from "@/shared/ui/ontology-node/map-kind-glyph";
import { controlClass } from "@/shared/ui";
import { useOntologyKindLabel } from "@/entities/ontology-class";
import type { CommitConcept } from "../../lib/commit-documents";
import { groupConceptsByKind } from "../../lib/concept-groups";
import type { CopyTranslate } from "../../lib/translator";

/**
 * Concept chips are an exclusive single selection starting at `concepts[0]`, exposed as a
 * radio group; a long mixed list stands under one heading per kind. The container keeps its own `tone:'secondary'` plus conditional border,
 * which never paints over a pressed chip's indigo.
 */
export function ConceptChips({
  t,
  concepts,
  focused,
  onPick,
  action = null,
}: {
  t: CopyTranslate;
  concepts: readonly CommitConcept[];
  /** The pressed chip; `null` while nothing is pressed, and the group then makes its first chip the tab stop (APG). */
  focused: string | null;
  onPick: (id: string) => void;
  /** The restore door, at the chip row's right end. */
  action?: React.ReactNode;
}) {
  const kindLabel = useOntologyKindLabel();
  const groups = groupConceptsByKind(concepts);
  // The arrow keys walk the chips in the order they are drawn, group by group.
  const ordered = groups.flatMap((group) => group.concepts);
  const position = new Map(ordered.map((concept, index) => [concept.id, index]));
  const conceptGroup = useRovingRadioGroup<string | null>({
    value: focused,
    values: ordered.map((concept) => concept.id),
    onChange: (id) => {
      if (id) onPick(id);
    },
  });

  return (
    <div className="flex flex-none flex-wrap items-end justify-between gap-x-4 gap-y-2.5 px-4 pt-4">
      <div {...conceptGroup.groupProps} aria-label={t("conceptChipsAria")} className="flex min-w-0 flex-col gap-3">
        {groups.map((group) => (
          <div key={group.kind || "all"} className="flex flex-col gap-1.5">
            {group.kind ? (
              <p className="flex items-center gap-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
                <OntologyMapKindGlyph kind={group.kind} size={12} />
                {kindLabel(group.kind)}
                <span className="tabular-nums text-[color:var(--color-text-quaternary)]">{group.concepts.length}</span>
              </p>
            ) : null}
            <div className="flex flex-wrap gap-1.5">
              {group.concepts.map((concept) => (
              <button
                key={concept.id}
                {...conceptGroup.itemProps(position.get(concept.id) ?? 0)}
                type="button"
                data-testid="atlas-git-concept-chip"
                data-document-anchor={focused === concept.id ? true : undefined}
                className={controlClass({
                  shape: "chip",
                  size: "md",
                  tone: "secondary",
                  active: focused === concept.id,
                  // The pressed chip's indigo border comes from the ramp; overriding it unconditionally here
                  // would remove that signal.
                  className: cn(
                    focused !== concept.id &&
                      "border-[color:var(--color-border-soft)] hover:border-[color:var(--color-indigo-a46)] hover:text-[color:var(--color-text-primary)]",
                  ),
                })}
              >
                <OntologyMapKindGlyph kind={concept.kind} size={12} />
                {concept.label}
              </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {action ? <div className="flex min-w-0 justify-end has-[[data-testid=atlas-git-restore-step]]:basis-full">{action}</div> : null}
    </div>
  );
}
