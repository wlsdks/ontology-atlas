import type { CSSProperties } from "react";
import { useTranslations } from "use-intl";
import type { DomainRelations } from "../../model/domain-relations";

/** Pairs the band lists at most; the header counts the rest. */
export const RELATION_PAIRS_MAX = 3;

/**
 * The band's height in px for `rows` pairs, from the rem sizes it is drawn with: 12px pads and a
 * 1px border round a 20px header, 10px down to the rows, each 40px tall and 6px apart (one 20px
 * line when no pair exists). The map gives this height up to it.
 */
export function relationsBandHeight(rows: number, remScale: number): number {
  const body = rows === 0 ? 20 : rows * 40 + (rows - 1) * 6;
  return Math.ceil((24 + 20 + 10 + body) * remScale) + 2;
}

/**
 * How the project's domains lean on each other: one row per domain pair, the two domains, a wire
 * as thick as the pair's share of the relations with the count on it, then the concept pairs named.
 */
/** `arrivalIndex` is the band's place in the map's staggered arrival: after every domain column. */
export function DomainRelationsBand({ relations, rows, arrivalIndex }: { relations: DomainRelations; rows: number; arrivalIndex: number }) {
  const t = useTranslations("projectPages.detail");
  const shown = relations.pairs.slice(0, rows);
  const hidden = relations.pairs.length - shown.length;
  const maxCount = Math.max(1, ...shown.map((pair) => pair.count));
  return (
    <section
      data-testid="project-detail-relations"
      aria-labelledby="project-detail-relations-title"
      style={{ "--motion-stagger-index": arrivalIndex } as CSSProperties}
      className="motion-stagger-in flex min-w-0 flex-col gap-2.5 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] px-3.5 py-3"
    >
      <header className="flex h-5 min-w-0 items-baseline gap-2">
        <h2 id="project-detail-relations-title" className="shrink-0 text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {t("relationsHeading")}
        </h2>
        <span data-testid="project-detail-relations-total" className="shrink-0 font-mono text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">
          {relations.total}
        </span>
        <span className="min-w-0 truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{t("relationsNote")}</span>
        <span className="flex-1" />
        {hidden > 0 ? <span className="shrink-0 text-label leading-label text-[color:var(--color-text-tertiary)]">{t("relationsMorePairs", { count: hidden })}</span> : null}
      </header>
      {shown.length === 0 ? (
        <p className="h-5 truncate text-body leading-body text-[color:var(--color-text-secondary)]">{t("relationsNone")}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {shown.map((pair) => {
            const names = pair.concepts.map((concept) => `${concept.from} — ${concept.to}`).join(" · ");
            return (
              <li
                key={`${pair.from.id}\u0000${pair.to.id}`}
                data-testid="project-detail-relation-pair"
                aria-label={t("relationPairLabel", { from: pair.from.title, to: pair.to.title, count: pair.count })}
                className="grid h-10 min-w-0 grid-cols-[minmax(4.5rem,max-content)_7.5rem_minmax(4.5rem,max-content)_minmax(0,1fr)] items-center gap-2.5 px-1"
              >
                <DomainChip title={pair.from.title} />
                <span aria-hidden className="flex h-6 items-center gap-1.5" style={{ "--wire": `${1 + Math.round((pair.count / maxCount) * 3)}px` } as CSSProperties}>
                  <span className="h-[var(--wire)] flex-1 rounded-full bg-[color:var(--color-indigo-line-a40)]" />
                  <b className="font-mono text-body leading-body font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)]">{pair.count}</b>
                  <span className="h-[var(--wire)] flex-1 rounded-full bg-[color:var(--color-indigo-line-a40)]" />
                </span>
                <DomainChip title={pair.to.title} />
                <span aria-hidden title={names} className="min-w-0 truncate text-label leading-label text-[color:var(--color-text-secondary)]">
                  {names}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function DomainChip({ title }: { title: string }) {
  return <span className="min-w-0 truncate text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{title}</span>;
}
