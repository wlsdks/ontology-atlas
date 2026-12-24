import { useChangedSinceReviewLine, type PastReview } from "@/features/vault-ontology";
import { remarkSectionHeadings } from "@/shared/lib/vault-document/concept-sections";
import { useSectionHeading } from "@/shared/lib/vault-document/use-section-heading";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { Check, Clipboard, Link2, CircleAlert, TriangleAlert } from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { Link } from '@/shared/ui/routing/link';
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/shared/lib/cn";
import { MARKDOWN_PROSE_CLASS } from "@/shared/ui/tokens/markdown-prose";
import { topologyMeaningEditorNodeAddress } from "@/entities/knowledge-graph";
import { useOntologyKindLabel } from "@/entities/ontology-class";
import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";
import { stripDuplicateHeading } from "@/shared/lib/vault-document/strip-duplicate-heading";
import type { ProjectSourceView } from "@/shared/lib/project-source/project-source-protocol";
import { CloseButton, controlClass, LastEditSubjectRow, useToast } from "@/shared/ui";
import type { BodyDocument } from "../model/use-body-draft";
import { OntologyMapKindGlyph } from "@/shared/ui/ontology-node/map-kind-glyph";
import { morphName, morphTargetProps } from "@/shared/motion/shared-element";
import { formatFullDetailHandoffChain, type FullDetailReachDepth } from "../lib/full-detail-handoff";
import type { FullDetailGroups } from "../lib/full-detail-groups";
import { FullDetailBodyEdit } from "./FullDetailBodyEdit";
import { FullDetailGroupsPanel } from "./FullDetailGroupsPanel";
import { FullDetailReachPanel, type FullDetailReach } from "./FullDetailReachPanel";
import type { AppAddress } from "@/shared/lib/navigation/app-address";

/**
 * The full-detail sheet, core first: a fixed header (kind, title, slug, freshness), then one
 * scroller: the body beside its code locations and relations, and below both the reach, the agent
 * prompt and the project source.
 * The host owns the frame; groups come from `buildFullDetailGroups` and reach from Rust's
 * `open_vault_reach`, so numbers cannot drift from the map.
 */

export interface FullDetailNode {
  id: string;
  title: string;
  /** The full original vault title — preserved as secondary text under the heading only
   *  when it differs from `title` (layering, not hiding). Identical, it is not rendered. */
  fullTitle?: string;
  kind: string;
  ownerTitle?: string | null;
  slug: string;
  /**
   * The name handed to an agent: the vault-relative slug, or the raw reference text for a concept
   * without a document (`resolveNodeAgentTarget`). Falls back to `slug`.
   */
  agentSlug?: string | null;
  documented?: boolean;
  fresh: boolean;
  /**
   * The datasheet's freshness sentence; when present it replaces the binary label so freshness has
   * one source (mtime).
   */
  updatedAtLabel?: string | null;
  /**
   * Last-edit provenance resolved by the caller from real data (`resolveNodeLastEditSubject`); null
   * hides the row.
   */
  lastEditSubject?: { kind: "agent" | "human"; ageLabel: string } | null;
  mtimeConflict?: boolean;
  /** The document left the folder while its page was open: the page keeps what it last said and offers nothing to do to it. */
  isGone?: boolean;
}

export interface FullDetailProjectSourceLabels {
  heading: string;
  sourceKind?: string;
  status: string;
  measuredAt: string;
  currentness: string;
  gap: string;
  action: string;
  busy: string;
}

export interface FullDetailProps {
  node: FullDetailNode;
  groups: FullDetailGroups;
  reach: FullDetailReach;
  titleId?: string;
  /** The node's own markdown body, never dropped (design gate). `null` renders the empty-body message. */
  bodyMarkdown: string | null;
  /** Makes the body editable in place when the vault is writable; null keeps it read-only. */
  explanationEdit?: {
    onSave: (next: string) => void | Promise<void>;
    document: BodyDocument;
  } | null;
  onSelectNode: (id: string) => void;
  onClose: () => void;
  documentAddress?: AppAddress | null;
  /**
   * Another document that records this node when it has none of its own, relabelled to name its
   * destination.
   */
  mentionDocumentAddress?: AppAddress | null;
  /**
   * The node's real code evidence (`deriveCodeLocations`); empty hides the section, never
   * fabricated.
   */
  codeLocations?: readonly string[];
  /**
   * The file the concept's document names. Listed with the code locations; where no code reader
   * exists (web) a card says why the code is not read here.
   */
  codePath?: string | null;
  /** The cited file that changed, or left its path, after the document was written; the panel's code row says the same. */
  changedEvidence?: { path: string; gone: boolean } | null;
  /** Who said the document was right and when, once it changed after that; the panel and the document say the same. */
  changedSinceReview?: PastReview | null;
  /** Same public, versioned receipt the compact project inspector and agent
   * brief consume. The private binding envelope is intentionally not part of
   * this prop. */
  projectSource?: ProjectSourceView | null;
  projectSourceLabels?: FullDetailProjectSourceLabels | null;
  projectSourceBusy?: boolean;
  projectSourceError?: string | null;
  /** Omit when the displayed bounded next action has no destination on this
   * surface. `use_current_evidence` stays actionable through the local
   * handoff-copy control. */
  onProjectSourceAction?: (() => void | Promise<void>) | null;
  className?: string;
}

const SHEET_PAD_X = "px-7";
const SECTION_CLASS = "mt-6 border-t border-[color:var(--map-panel-border)] pt-5";
/** Under two columns' width the relations follow the body, a line between them as between the other sections. */
const SECTION_RULE_WHEN_STACKED = "border-t border-[color:var(--map-panel-border)] pt-5 @[44rem]:border-t-0 @[44rem]:pt-0";
const SECTION_HEADING_CLASS = "text-body font-[var(--font-weight-signature)] text-[color:var(--map-panel-text-primary)]";
const SHEET_LINK_CLASS = controlClass({
  shape: "link",
  size: "lg",
  scope: "panel",
  className: "touch-hit-expand shrink-0 hover:text-[color:var(--map-panel-text-secondary)]",
});

export function FullDetail({
  node,
  groups,
  reach,
  titleId,
  bodyMarkdown,
  explanationEdit,
  onSelectNode,
  onClose,
  documentAddress,
  mentionDocumentAddress = null,
  codeLocations = [],
  codePath = null,
  changedEvidence = null,
  changedSinceReview = null,
  projectSource = null,
  projectSourceLabels = null,
  projectSourceBusy = false,
  projectSourceError = null,
  onProjectSourceAction = null,
  className,
}: FullDetailProps) {
  const t = useTranslations("fullDetail");
  const tPath = useTranslations("copyFilePath");
  const codePaths = codePath && !codeLocations.includes(codePath) ? [codePath, ...codeLocations] : codeLocations;
  // Same editProvenance namespace as DocFrontmatterBlock and OntologyMapDetailPanel, so the
  // three cannot drift.
  const tProvenance = useTranslations("editProvenance");
  const tCode = useTranslations("codeReader");
  const tDatasheet = useTranslations("topology.nodeDatasheet");
  const getKindLabel = useOntologyKindLabel();
  const { show } = useToast();
  const copyPathFeedback = useCopyFeedback();
  const copyHandoffFeedback = useCopyFeedback();
  const [step, setStep] = useState<FullDetailReachDepth>(3);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    // Passive: the host dialog records its opener in a layout effect, before this moves focus.
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  const handoffChain = useMemo(() => {
    const nodeChain = formatFullDetailHandoffChain(node.agentSlug ?? node.slug, step, {
        documented: node.documented,
        kind: node.kind,
      });
    return node.kind === "project" && projectSource
      ? `${nodeChain}\n\n${projectSource.handoff}`
      : nodeChain;
  }, [node.agentSlug, node.slug, node.documented, node.kind, step, projectSource]);

  // A concept that only other notes mention has no file to point at, and neither has a deleted one.
  const filePath = node.isGone || node.documented === false ? null : `${node.agentSlug ?? node.slug}.md`;
  const handleCopyFilePath = useCallback(async () => {
    if (filePath === null) return;
    const copied = await copyPathFeedback.copy(filePath);
    show(tPath(copied ? "copied" : "failed"), copied ? "success" : "error");
  }, [copyPathFeedback, filePath, show, tPath]);

  const handleCopyHandoff = useCallback(async () => {
    const ok = await copyHandoffFeedback.copy(handoffChain);
    if (ok) show(t("handoff.copied"), "success");
  }, [copyHandoffFeedback, handoffChain, show, t]);

  const showProjectSource =
    node.kind === "project" && projectSource !== null && projectSourceLabels !== null;
  const projectSourceAction = projectSource?.nextAction.id === "use_current_evidence"
    ? handleCopyHandoff
    : onProjectSourceAction;
  const readBody = stripDuplicateHeading(bodyMarkdown, node.title, node.fullTitle);
  const changedLine = useChangedSinceReviewLine();
  const sectionHeading = useSectionHeading(readBody ?? null);
  const hasBody = Boolean(readBody && readBody.trim().length > 0);

  return (
    <div
      data-testid="full-detail"
      data-fulldetail-node={node.id}
      className={cn("full-detail flex min-h-0 flex-1 flex-col", className)}
    >
      <header className={cn("shrink-0 border-b border-[color:var(--map-panel-border)] pt-3 pb-4", SHEET_PAD_X)}>
        <div className="flex min-h-8 items-center gap-2">
          <p
            data-testid="full-detail-kind"
            className="flex min-w-0 flex-1 items-center gap-1.5 text-label text-[color:var(--map-panel-text-tertiary)]"
          >
            <OntologyMapKindGlyph kind={node.kind} size={12} />
            <span className="shrink-0">{getKindLabel(node.kind)}</span>
            {node.ownerTitle ? (
              <>
                <span aria-hidden="true" className="text-[color:var(--map-panel-text-quaternary)]">·</span>
                <span className="min-w-0 truncate text-[color:var(--map-panel-text-secondary)]">{node.ownerTitle}</span>
              </>
            ) : null}
          </p>
          <div className="-mr-2 flex shrink-0 items-center gap-1">
            {filePath !== null ? (
              <button
                type="button"
                onClick={handleCopyFilePath}
                aria-label={tPath("label")}
                title={tPath("label")}
                data-testid="full-detail-copy-path"
                className={controlClass({
                  shape: "icon",
                  size: "lg",
                  scope: "panel",
                  className:
                    "hover:bg-[color:var(--map-panel-row-hover)] hover:text-[color:var(--map-panel-text-secondary)]",
                })}
              >
                <Link2 size={ICON_SIZE.md} />
              </button>
            ) : null}
            <CloseButton
              onClick={onClose}
              label={t("close")}
              data-testid="full-detail-close"
              className="text-[color:var(--map-panel-text-tertiary)] hover:bg-[color:var(--map-panel-row-hover)] hover:text-[color:var(--map-panel-text-secondary)]"
            />
          </div>
        </div>
        <h2
          id={titleId}
          ref={headingRef}
          data-testid="full-detail-title"
          tabIndex={-1}
          className="mt-1 [overflow-wrap:anywhere] text-display font-[var(--font-weight-strong)] tracking-[var(--tracking-card)] text-[color:var(--map-panel-text-primary)] focus:outline-none"
        >
          <span {...morphTargetProps(morphName("concept", node.id))} className="inline-block max-w-full">
            {node.title}
          </span>
        </h2>
        {node.fullTitle && node.fullTitle !== node.title ? (
          <p
            data-testid="full-detail-full-title"
            className="mt-0.5 [overflow-wrap:anywhere] text-body text-[color:var(--map-panel-text-tertiary)]"
          >
            {node.fullTitle}
          </p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-label text-[color:var(--map-panel-text-tertiary)]">
          <span className="min-w-0 max-w-full [overflow-wrap:anywhere] font-mono text-[color:var(--map-panel-text-quaternary)]">{node.slug}</span>
          {node.isGone ? null : (
          <>
          <span aria-hidden="true" className="text-[color:var(--map-panel-text-quaternary)]">·</span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-[6px] w-[6px] shrink-0 rounded-full"
              style={{
                backgroundColor: node.fresh
                  ? "var(--map-panel-power-on)"
                  : "var(--map-panel-power-off)",
              }}
            />
            <span data-testid="full-detail-freshness">
              {node.updatedAtLabel ?? (node.fresh ? t("freshOn") : t("freshOff"))}
            </span>
          </span>
          </>
          )}
          {node.lastEditSubject ? (
            <div className="min-w-0 ml-2">
              <LastEditSubjectRow
                kind={node.lastEditSubject.kind}
                prefixLabel={tProvenance("prefix")}
                subjectLabel={tProvenance(
                  node.lastEditSubject.kind === "agent" ? "subjectAgent" : "subjectHuman",
                )}
                ageLabel={node.lastEditSubject.ageLabel}
              />
            </div>
          ) : null}
        </div>
        {changedSinceReview ? (
          <p data-testid="full-detail-changed-since-review" className="mt-2 flex items-start gap-2 text-body leading-body text-[color:var(--map-panel-text-secondary)]">
            <CircleAlert size={ICON_SIZE.sm} aria-hidden className="mt-1 shrink-0 text-[color:var(--color-status-warning)]" />
            <span>{changedLine(changedSinceReview)}</span>
          </p>
        ) : null}
      </header>

      <div
        data-fulldetail-scroll
        // The fade sits inside the space at the end, so it only touches content that scrolls on. That
        // space is content, not padding, so an edit's Save row can stand at the very bottom.
        className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain pt-5 after:block after:h-7 [mask-image:linear-gradient(to_bottom,black_calc(100%-1.5rem),transparent)] has-[[data-testid=node-explanation-edit]]:[mask-image:none]", SHEET_PAD_X)}
      >
        {/* What it is stands beside its code and relations. Two rows on the right: the code's own height, then the rest. */}
        <div className="@container">
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-10 gap-y-6 @[44rem]:grid-cols-[minmax(0,1fr)_18rem] @[44rem]:grid-rows-[auto_1fr]">
        {/* A body's own `#` heading steps down one level so it never rivals the sheet's title. */}
        <section data-fulldetail-body className="group/body min-w-0 @[44rem]:row-span-2 @[44rem]:-mt-1.5 [&_[data-testid=node-explanation-rendered]_h1]:text-title">
          {node.isGone ? (
            <p data-testid="full-detail-gone" role="status" className="mb-3 flex items-start gap-2 text-body leading-body text-[color:var(--map-panel-text-secondary)]">
              <TriangleAlert size={ICON_SIZE.md} aria-hidden className="mt-0.5 shrink-0 text-[color:var(--color-status-warning)]" />
              <span>{t("body.gone")}{hasBody ? ` ${t("body.goneText")}` : null}</span>
            </p>
          ) : null}
          {/* An open editor holds its own text and says itself that the file changed. */}
          {node.mtimeConflict && !node.isGone ? (
            <p data-testid="mtime-conflict-badge" role="status" className="mb-3 flex items-start gap-2 text-body leading-body group-has-[[data-testid=node-explanation-edit]]/body:hidden text-[color:var(--map-panel-text-secondary)]">
              <TriangleAlert size={ICON_SIZE.md} aria-hidden className="mt-0.5 shrink-0 text-[color:var(--color-status-warning)]" />
              <span>{tProvenance("conflictMessage")}</span>
            </p>
          ) : null}
          {explanationEdit ? (
            <FullDetailBodyEdit
              key={`${explanationEdit.document.vaultScope} ${explanationEdit.document.slug}`}
              onSave={explanationEdit.onSave}
              document={explanationEdit.document}
            />
          ) : hasBody ? (
            /* Shared prose constant: `@tailwindcss/typography` is not installed, so `prose` emits nothing. */
            <div
              className={cn(
                "min-w-0 max-w-[var(--measure-prose)] overflow-x-auto [overflow-wrap:anywhere] text-body-lg leading-prose text-[color:var(--map-panel-text-secondary)]",
                MARKDOWN_PROSE_CLASS,
                "[&_h1]:text-title",
              )}
            >
              <ReactMarkdown remarkPlugins={[remarkGfm, () => remarkSectionHeadings(sectionHeading)]}>{readBody}</ReactMarkdown>
            </div>
          ) : node.isGone ? null : (
            <p className="text-body text-[color:var(--map-panel-text-tertiary)]">{t("body.empty")}</p>
          )}
        </section>

        {codePaths.length > 0 || changedEvidence ? (
          <section data-fulldetail-code-locations className="order-first min-w-0 @[44rem]:order-none @[44rem]:col-start-2">
            <h3 className={SECTION_HEADING_CLASS}>{t("codeLocations.heading")}</h3>
            <ul className="-mx-1.5 mt-1.5 flex flex-col gap-1">
              {codePaths.map((path) => (
                <FullDetailCodeLocationRow
                  key={path}
                  path={path}
                  copyLabel={t("codeLocations.copy")}
                  copiedLabel={t("codeLocations.copied")}
                />
              ))}
            </ul>
            {changedEvidence ? (
              <p
                data-testid="full-detail-code-changed"
                className="mt-1.5 flex min-w-0 items-start gap-2 text-label leading-label text-[color:var(--map-panel-text-secondary)]"
              >
                <span className="flex h-[1lh] shrink-0 items-center" aria-hidden>
                  <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--color-status-warning)]" />
                </span>
                <span className="min-w-0 break-words">
                  {codePaths.length === 1 && codePaths[0] === changedEvidence.path
                    ? tCode(changedEvidence.gone ? "row.goneHere" : "row.changedHere")
                    : tCode(changedEvidence.gone ? "row.gone" : "row.changed", { path: changedEvidence.path })}
                </span>
              </p>
            ) : null}
          </section>
        ) : null}

        {/* Its relations left the map with its file, so "none yet" would be untrue. */}
        {node.isGone ? null : (
        <FullDetailGroupsPanel
          className={cn("min-w-0 @[44rem]:col-start-2", SECTION_RULE_WHEN_STACKED)}
          groups={groups}
          onSelectNode={onSelectNode}
          labels={{
            containsTitle: t("groups.containsTitle"),
            usedByTitle: t("groups.usedByTitle"),
            dependsOnTitle: t("groups.dependsOnTitle"),
            belongsToTitle: t("groups.belongsToTitle"),
            relatedTitle: t("groups.relatedTitle"),
            freshDotTitle: t("groups.freshDotTitle"),
            directLinks: (count) => t("groups.directLinks", { count }),
            domainCount: (count) => t("groups.domainCount", { count }),
            domainLinks: (count) => t("groups.domainLinks", { count }),
            empty: tDatasheet("noConnections"),
            showAll: (count) => t("groups.showAll", { count }),
            showFewer: t("groups.showFewer"),
          }}
          action={
            <Link
              {...topologyMeaningEditorNodeAddress(node.id)}
              onClick={onClose}
              data-testid="full-detail-open-studio"
              className={SHEET_LINK_CLASS}
            >
              {t("handoff.openStudio")}
            </Link>
          }
        />
        )}
        </div>
        </div>

        {node.isGone ? null : (
        <>
        <FullDetailReachPanel
          className={SECTION_CLASS}
          reach={reach}
          direct={groups.domainLevel ? null : { out: groups.dependsOn.total, in: groups.usedBy.total }}
          step={step}
          onChangeStep={setStep}
          labels={{
            summary: (depth, count, total) => t("reach.summary", { depth, count, total }),
            direct: (counts) => t("reach.direct", counts),
            stepsAria: t("reach.stepsAria"),
            selfDomainLabel: t("reach.selfDomainLabel"),
            noDomainLabel: t("reach.noDomainLabel"),
            domainsHidden: (hidden) => t("reach.domainsHidden", { count: hidden }),
          }}
        />

        <section data-fulldetail-handoff className={SECTION_CLASS}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h3 className={cn("min-w-0 flex-1", SECTION_HEADING_CLASS)}>{t("handoff.label")}</h3>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <button
                type="button"
                onClick={handleCopyHandoff}
                data-testid="full-detail-handoff-copy"
                className={controlClass({ shape: "chip", size: "lg", className: "shrink-0 border-[color:var(--map-indigo-border)] bg-[color:var(--map-panel-action-surface)] font-[var(--font-weight-signature)] text-[color:var(--map-indigo-bright)] hover:bg-[color:var(--map-panel-row-hover)] hover:border-[color:var(--map-indigo)]" })}
              >
                {t("handoff.copy")}
              </button>
              {/* Each link leaves the map, so it closes the sheet first rather than act unseen beneath it. */}
              {documentAddress ? (
                <Link {...documentAddress} onClick={onClose} data-testid="full-detail-open-document" className={SHEET_LINK_CLASS}>
                  {t("handoff.openDocument")}
                </Link>
              ) : mentionDocumentAddress ? (
                <Link
                  {...mentionDocumentAddress}
                  onClick={onClose}
                  title={t("handoff.openMentionDocumentTip")}
                  data-testid="full-detail-open-mention-document"
                  className={SHEET_LINK_CLASS}
                >
                  {t("handoff.openMentionDocument")}
                </Link>
              ) : null}
            </div>
          </div>
          <code className="mt-3 block min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] font-mono text-label leading-label text-[color:var(--map-panel-text-tertiary)]">
            {handoffChain}
          </code>
        </section>
        </>
        )}

        {showProjectSource && !node.isGone ? (
          <section
            data-testid="full-detail-project-source"
            data-source-version={projectSource.contractVersion}
            data-source-status={projectSource.status}
            data-source-measured-at={projectSource.measuredAt ?? "unmeasured"}
            data-source-top-gap={projectSource.topGap?.id ?? "none"}
            data-source-action={projectSource.nextAction.id}
            data-source-currentness={projectSource.currentness}
            data-source-cardinality={projectSource.bindingCardinality}
            aria-live="polite"
            className={cn(SECTION_CLASS, "grid gap-2 grid-cols-[minmax(0,1fr)_auto] items-end")}
          >
            <div className="min-w-0">
              <h3 className={SECTION_HEADING_CLASS}>
                {projectSourceLabels.heading}
                {projectSourceLabels.sourceKind ? (
                  <span className="ml-2 font-mono text-label font-normal text-[color:var(--map-panel-text-quaternary)]">
                    {projectSourceLabels.sourceKind}
                  </span>
                ) : null}
              </h3>
              <p className="mt-1 text-body-lg font-[var(--font-weight-signature)] text-[color:var(--map-panel-text-primary)]">
                {projectSourceLabels.status}
              </p>
              <p className="mt-0.5 text-body text-[color:var(--map-panel-text-tertiary)]">
                {projectSourceLabels.measuredAt}
                <span className="mx-1.5 text-[color:var(--map-panel-text-quaternary)]">·</span>
                {projectSourceLabels.currentness}
              </p>
              <p className="mt-2 [overflow-wrap:anywhere] text-body text-[color:var(--map-panel-text-secondary)]">
                {projectSourceLabels.gap}
              </p>
              {projectSourceError ? (
                <p
                  role="status"
                  className="mt-1.5 text-body text-[color:var(--color-danger-text)]"
                >
                  {projectSourceError}
                </p>
              ) : null}
            </div>
            {projectSourceAction ? (
              <button
                type="button"
                onClick={() => void projectSourceAction()}
                disabled={projectSourceBusy}
                aria-busy={projectSourceBusy}
                className={controlClass({ shape: "chip", className: "border-[color:var(--map-indigo-border)] bg-[color:var(--map-panel-action-surface)] px-3 py-1.5 font-[var(--font-weight-signature)] text-[color:var(--map-indigo-bright)] hover:border-[color:var(--map-indigo)] hover:bg-[color:var(--map-panel-row-hover)] disabled:cursor-wait justify-self-end" })}
              >
                {projectSourceBusy ? projectSourceLabels.busy : projectSourceLabels.action}
              </button>
            ) : (
              <span className="text-body font-[var(--font-weight-signature)] text-[color:var(--map-indigo-bright)] justify-self-end">
                {projectSourceLabels.action}
              </span>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}

/**
 * One code location row, duplicated from the datasheet's `CodeLocationRow` because FSD forbids
 * widget-to-widget imports.
 */
/** The end of a path names its file, so it stays whole and the folders give way to the column's width. */
const PATH_END = 16;

function FullDetailCodeLocationRow({
  path,
  copyLabel,
  copiedLabel,
}: {
  path: string;
  copyLabel: string;
  copiedLabel: string;
}) {
  const { state, copy } = useCopyFeedback();
  return (
    <li
      data-fulldetail-code-location={path}
      className="flex min-h-[32px] w-full items-center gap-2 rounded-chip px-1.5 py-1.5"
    >
      <span
        title={path}
        className="flex min-w-0 flex-1 font-mono text-label text-[color:var(--map-panel-text-tertiary)]"
      >
        <span className="min-w-0 truncate">{path.slice(0, -PATH_END)}</span>
        <span className="shrink-0">{path.slice(-PATH_END)}</span>
      </span>
      <button
        type="button"
        onClick={() => void copy(path)}
        aria-label={state === "copied" ? copiedLabel : copyLabel}
        title={state === "copied" ? copiedLabel : copyLabel}
        data-testid="full-detail-code-location-copy"
        /*
         * The box uses the square ramp's `sm` (24px); the row is already `min-h-[32px]`, so height
         * is unchanged.
         */
        className={controlClass({
          shape: "icon",
          size: "sm",
          tone: "muted",
          scope: "panel",
          className:
            "shrink-0 hover:bg-[color:var(--map-panel-row-hover)] hover:text-[color:var(--map-panel-text-secondary)]",
        })}
      >
        {state === "copied" ? <Check size={ICON_SIZE.sm} aria-hidden /> : <Clipboard size={ICON_SIZE.sm} aria-hidden />}
      </button>
    </li>
  );
}
