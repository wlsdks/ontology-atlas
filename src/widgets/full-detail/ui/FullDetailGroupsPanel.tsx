import { type ReactNode, useState } from "react";
import { OntologyMapKindGlyph } from "@/shared/ui/ontology-node/map-kind-glyph";
import type {
  FullDetailConnectionRow,
  FullDetailDomainLink,
  FullDetailGroups,
  FullDetailGroupView,
} from "../lib/full-detail-groups";
import { controlClass } from '@/shared/ui/control-class';

/**
 * The relations beside the body, one group under the other: what holds the concept, what points at
 * it, what it points at, what it holds. A group with no rows is not drawn; its heading names the
 * relation, so a row is only the concept's kind and name, and navigates on click.
 */

/** Enough rows to read a group by, few enough that the next group starts in view. */
const ROWS_SHOWN = 5;


export interface FullDetailGroupsLabels {
  containsTitle: string;
  usedByTitle: string;
  dependsOnTitle: string;
  belongsToTitle: string;
  relatedTitle: string;
  freshDotTitle: string;
  directLinks: (count: number) => string;
  domainCount: (count: number) => string;
  domainLinks: (count: number) => string;
  caption: string;
  empty: string;
  showAll: (count: number) => string;
  showFewer: string;
}

const ROW_CLASS = controlClass({ shape: "chip", className: "flex min-w-0 gap-2 border-transparent px-1.5 py-1 text-left text-[color:var(--map-panel-text-secondary)] hover:border-[color:var(--map-panel-text-quaternary)] hover:text-[color:var(--map-panel-text-primary)]" });
const COUNT_CLASS = "shrink-0 font-mono text-label tabular-nums text-[color:var(--map-panel-text-tertiary)]";

function Row({
  row,
  onSelectNode,
  freshDotTitle,
  showChildCount,
}: {
  row: FullDetailConnectionRow;
  onSelectNode: (id: string) => void;
  freshDotTitle: string;
  /** Only the contains group counts children, so a number beside a partner always means its links. */
  showChildCount: boolean;
}) {
  return (
    <button type="button" onClick={() => onSelectNode(row.id)} data-fulldetail-row={row.id} className={ROW_CLASS}>
      <OntologyMapKindGlyph kind={row.kind} size={14} />
      <span className="min-w-0 flex-1 truncate">{row.title}</span>
      {row.fresh ? (
        <span
          aria-hidden="true"
          title={freshDotTitle}
          className="h-[5px] w-[5px] shrink-0 rounded-full"
          style={{ backgroundColor: "var(--map-panel-power-on)" }}
        />
      ) : null}
      {showChildCount && row.childCount > 0 ? <span className={COUNT_CLASS}>{row.childCount}</span> : null}
    </button>
  );
}

function DomainRow({
  link,
  onSelectNode,
  linksTitle,
}: {
  link: FullDetailDomainLink;
  onSelectNode: (id: string) => void;
  linksTitle: string;
}) {
  return (
    <button type="button" onClick={() => onSelectNode(link.id)} data-fulldetail-domain-row={link.id} className={ROW_CLASS}>
      <OntologyMapKindGlyph kind="domain" size={14} />
      <span className="min-w-0 flex-1 truncate">{link.title}</span>
      <span title={linksTitle} className={COUNT_CLASS}>
        <span aria-hidden="true">{link.links}</span>
        <span className="sr-only">{`, ${linksTitle}`}</span>
      </span>
    </button>
  );
}

interface GroupSpec {
  dataGroup: string;
  title: string;
  view: FullDetailGroupView;
  domains?: readonly FullDetailDomainLink[];
}

function Group({
  spec,
  labels,
  onSelectNode,
}: {
  spec: GroupSpec;
  labels: FullDetailGroupsLabels;
  onSelectNode: (id: string) => void;
}) {
  const { dataGroup, title, view, domains } = spec;
  const [open, setOpen] = useState(false);
  const all = [
    ...(domains ?? []).map((link) => (
      <DomainRow key={link.id} link={link} onSelectNode={onSelectNode} linksTitle={labels.domainLinks(link.links)} />
    )),
    ...(domains && view.rows.length > 0
      ? [
          <p key="direct" data-fulldetail-direct-links={dataGroup} className="mt-2 px-1.5 text-label leading-label text-[color:var(--map-panel-text-tertiary)]">
            {labels.directLinks(view.total)}
          </p>,
        ]
      : []),
    ...view.rows.map((row) => (
      <Row key={row.id} row={row} onSelectNode={onSelectNode} freshDotTitle={labels.freshDotTitle} showChildCount={dataGroup === "contains"} />
    )),
  ];
  // One row more is shown rather than hidden behind a press.
  const foldable = all.length > ROWS_SHOWN + 1;
  return (
    <section data-fulldetail-group={dataGroup} className="w-full min-w-0">
      <h3 className="flex items-baseline gap-2 text-body font-[var(--font-weight-signature)] text-[color:var(--map-panel-text-primary)]">
        <span className="min-w-0 truncate">{title}</span>
        <span data-fulldetail-group-total={dataGroup} className={`${COUNT_CLASS} font-sans`}>
          {domains ? labels.domainCount(domains.length) : view.total}
        </span>
      </h3>
      <div className="-mx-1.5 mt-1.5 flex flex-col">
        {foldable && !open ? all.slice(0, ROWS_SHOWN) : all}
      </div>
      {foldable ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          data-testid={`full-detail-show-all-${dataGroup}`}
          className={controlClass({ shape: "link", size: "md", scope: "panel", className: "mt-1.5 touch-hit-expand hover:text-[color:var(--map-panel-text-secondary)]" })}
        >
          {open ? labels.showFewer : labels.showAll((domains?.length ?? 0) + view.rows.length)}
        </button>
      ) : null}
    </section>
  );
}

export function FullDetailGroupsPanel({
  groups,
  labels,
  onSelectNode,
  action,
  className,
}: {
  groups: FullDetailGroups;
  labels: FullDetailGroupsLabels;
  onSelectNode: (id: string) => void;
  /** The way to change them, under the groups. */
  action: ReactNode;
  className?: string;
}) {
  const partners = (links: readonly FullDetailDomainLink[] | undefined) => (links && links.length > 0 ? links : undefined);
  const drawn = (spec: GroupSpec) => spec.view.total > 0 || spec.domains !== undefined;
  const shown = [
    { dataGroup: "belongs-to", title: labels.belongsToTitle, view: groups.belongsTo },
    { dataGroup: "used-by", title: labels.usedByTitle, view: groups.usedBy, domains: partners(groups.domainLevel?.usedBy) },
    { dataGroup: "depends-on", title: labels.dependsOnTitle, view: groups.dependsOn, domains: partners(groups.domainLevel?.needs) },
    { dataGroup: "contains", title: labels.containsTitle, view: groups.contains },
    { dataGroup: "related", title: labels.relatedTitle, view: groups.related },
  ].filter(drawn);
  const directed = shown.some((spec) => spec.dataGroup === "used-by" || spec.dataGroup === "depends-on");

  return (
    <div className={`flex flex-col items-start gap-6 ${className ?? ""}`}>
      {shown.length === 0 ? (
        <p data-fulldetail-groups-empty className="text-body text-[color:var(--map-panel-text-tertiary)]">
          {labels.empty}
        </p>
      ) : null}
      {shown.map((spec) => (
        <Group key={spec.dataGroup} spec={spec} labels={labels} onSelectNode={onSelectNode} />
      ))}
      <div className="flex flex-col items-start gap-1.5">
        {action}
        {directed ? (
          <p data-fulldetail-groups-caption className="text-label leading-label text-[color:var(--map-panel-text-tertiary)]">
            {labels.caption}
          </p>
        ) : null}
      </div>
    </div>
  );
}
