import { useRef, type ReactNode } from "react";
import { useTranslations } from "use-intl";
import { OntologyMapKindGlyph } from "@/shared/ui";
import { useCompositionFrame } from "./use-composition-frame";

/** Five ghost cells sketch the map the project does not have yet, as fractions of the frame. */
const GHOST_CELLS = [
  { left: 6, top: 10, width: 38, height: 50 },
  { left: 47, top: 10, width: 47, height: 28 },
  { left: 47, top: 42, width: 22, height: 40 },
  { left: 72, top: 42, width: 22, height: 40 },
  { left: 6, top: 64, width: 38, height: 18 },
] as const;

/** A project with no domains: a dashed frame where the map will stand, and the two ways to start one. */
export function CompositionEmpty({ actions }: { actions: ReactNode }) {
  const t = useTranslations("projectPages.detail");
  const frameRef = useRef<HTMLDivElement>(null);
  const { height } = useCompositionFrame(frameRef);
  return (
    <div
      ref={frameRef}
      data-testid="project-detail-composition-empty"
      style={{ height }}
      className="relative flex items-center justify-center rounded-card border border-dashed border-[color:var(--color-border-strong)]"
    >
      {GHOST_CELLS.map((ghost) => (
        <span
          key={`${ghost.left}-${ghost.top}`}
          aria-hidden
          className="absolute rounded-chip border border-dashed border-[color:var(--color-border-soft)]"
          style={{ left: `${ghost.left}%`, top: `${ghost.top}%`, width: `${ghost.width}%`, height: `${ghost.height}%` }}
        />
      ))}
      <div className="relative flex flex-col items-center gap-3 rounded-card bg-[color:var(--color-canvas)] px-6 py-4">
        <OntologyMapKindGlyph kind="domain" size={28} />
        <p className="text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t("domainEmptyTitle")}</p>
        <div className="flex flex-wrap justify-center gap-2">{actions}</div>
      </div>
    </div>
  );
}
