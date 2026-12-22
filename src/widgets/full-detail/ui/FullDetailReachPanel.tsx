import type { OutwardDomain, OutwardReach } from "@/shared/lib/open-vault/graph-protocol";
import type { FullDetailReachDepth } from "../lib/full-detail-handoff";
import { HiddenCountLine } from "@/shared/ui/status/hidden-count-line";
import { SegmentedControl } from "@/shared/ui/fields/segmented-control";

/**
 * Outward reach: one sentence, a 1/2/3 step selector and a per-domain bar breakdown. Indigo is
 * reserved for the self domain here (`.claude/rules/design.md`).
 */
export interface FullDetailReach {
  value: OutwardReach | null;
  /** Rust has been asked: the section keeps its place, so the answer moves nothing above it. */
  waiting: boolean;
}

export interface FullDetailReachLabels {
  summary: (depth: number, count: number, total: number) => string;
  /** How many point at the concept too, which the steps outward never say. */
  direct: (counts: { out: number; in: number }) => string;
  /** The depth control's accessible name; an exclusive choice is a radiogroup and needs one. */
  stepsAria: string;
  selfDomainLabel: string;
  noDomainLabel: string;
  domainsHidden: (hidden: number) => string;
}

const STEPS: readonly FullDetailReachDepth[] = [1, 2, 3];
const DOMAIN_ROW_LIMIT = 7;

function domainDisplayName(
  row: OutwardDomain,
  labels: FullDetailReachLabels,
): string {
  if (row.isOwn) return labels.selfDomainLabel;
  return row.title ?? labels.noDomainLabel;
}

export function FullDetailReachPanel({
  reach,
  direct,
  step,
  onChangeStep,
  labels,
  className,
}: {
  reach: FullDetailReach;
  /** Null for a domain, whose relations are counted by domain. */
  direct: { out: number; in: number } | null;
  step: FullDetailReachDepth;
  onChangeStep: (step: FullDetailReachDepth) => void;
  labels: FullDetailReachLabels;
  className?: string;
}) {
  if (reach.value === null && !reach.waiting) return null;
  const { totalConcepts = 0, byDepth } = reach.value ?? {};
  const atDepth = byDepth?.[step - 1];
  const domains = atDepth?.domains ?? [];
  const topRows = domains.slice(0, DOMAIN_ROW_LIMIT);

  return (
    <section data-fulldetail-reach className={className}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p
          data-fulldetail-reach-summary
          className="min-h-[1lh] min-w-0 flex-1 text-body font-[var(--font-weight-signature)] tabular-nums text-[color:var(--map-panel-text-primary)]"
        >
          {atDepth ? labels.summary(step, atDepth.concepts, totalConcepts) : null}
        </p>
        <span data-fulldetail-reach-steps className="inline-flex">
          <SegmentedControl<FullDetailReachDepth>
            ariaLabel={labels.stepsAria}
            value={step}
            options={STEPS.map((candidate) => ({
              value: candidate,
              label: <span className="min-w-2 text-center tabular-nums">{candidate}</span>,
              testId: `fulldetail-reach-step-${candidate}`,
            }))}
            onChange={onChangeStep}
            size="md"
          />
        </span>
      </div>
      {direct ? (
        <p data-fulldetail-reach-direct className="mt-1 text-label leading-label tabular-nums text-[color:var(--map-panel-text-tertiary)]">
          {labels.direct(direct)}
        </p>
      ) : null}
      {topRows.length > 0 ? (
        <div
          data-fulldetail-domain-bars
          className="mt-3 grid items-center gap-x-3.5 gap-y-1.5 grid-cols-[170px_1fr_44px]"
        >
          {topRows.map((row) => (
            <DomainBarRow
              key={row.domain ?? "no-domain"}
              row={row}
              total={totalConcepts}
              displayName={domainDisplayName(row, labels)}
            />
          ))}
        </div>
      ) : null}
      <HiddenCountLine
        data-testid="fulldetail-reach-domains-hidden"
        className="mt-2.5"
        total={domains.length}
        shown={topRows.length}
        label={labels.domainsHidden}
      />
    </section>
  );
}

function DomainBarRow({
  row,
  total,
  displayName,
}: {
  row: OutwardDomain;
  total: number;
  displayName: string;
}) {
  const widthPercent = Math.max(1, Math.round((row.concepts / Math.max(total, 1)) * 1000) / 10);
  return (
    <>
      <span
        className={[
          "truncate text-body",
          row.isOwn
            ? "text-[color:var(--map-panel-text-secondary)]"
            : "text-[color:var(--map-panel-text-tertiary)]",
        ].join(" ")}
      >
        {displayName}
      </span>
      {/* eslint-disable-next-line no-restricted-syntax -- the 2px hairline radius of a 3px-tall gauge track is an exception outside chip(6px). */}
      <span className="relative h-[3px] overflow-hidden rounded-[2px] bg-[color:var(--map-panel-border)]">
        <span
          // eslint-disable-next-line no-restricted-syntax -- the fill paired with the gauge track above, same 2px hairline radius.
          className="absolute inset-y-0 left-0 rounded-[2px]"
          style={{
            width: `${widthPercent}%`,
            backgroundColor: row.isOwn
              ? "var(--map-indigo)"
              : "var(--map-panel-text-quaternary)",
          }}
        />
      </span>
      <span className="text-right text-label text-[color:var(--map-panel-text-tertiary)]">
        {row.concepts}
      </span>
    </>
  );
}
