import { useId, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useTranslations } from "use-intl";
import { Link } from '@/shared/ui/routing/link';
import { docsVaultAddress } from "@/entities/docs-vault";
import { topologyFocusAddress } from "@/entities/project";
import type { MapEvidenceAvailability } from "@/features/vault-ontology";
import { Button, Dialog, DialogBody, DialogFooter, OntologyMapKindGlyph } from "@/shared/ui";
import { truncateMiddlePath } from "@/shared/lib/concept-display/truncate-middle-path";
import { EXIT_TRANSITION, MOTION } from "@/shared/motion";
import { controlClass } from "@/shared/ui/control-class";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { cn } from "@/shared/lib/cn";
import { groupRowsByReason, type ProjectToCheck, type ToCheckReason, type ToCheckRow } from "../../model/project-to-check";
import { ConceptMark, CrossFadeText, SECTION_HEADING_CLASS, SectionHeadingLine, rowMotion, useArrival } from "./now-parts";

const DIALOG_ROWS_PER_REASON = 100;
/** Reasons a person resolves in the document; a stale capability is judged beside its code on the map. */
const DOCUMENT_REASONS: ReadonlySet<ToCheckReason> = new Set(["raised", "changed-since-review", "unverifiable", "definition-missing"]);
const PATH_CHARACTERS = 48;

/** Two lines at one fixed height, so three slots are reserved before any reason is known. */
const ROW_CLASS = controlClass({
  shape: "row",
  size: "md",
  tone: "secondary",
  hoverSurface: "lift",
  hoverInk: "strong",
  className: "group/row h-14 w-full gap-3 px-2 py-1.5",
});

export function ToCheckSection({
  projectName,
  toCheck,
  availability,
  staleCount,
  comparedCount,
  reviewReading,
  reducedMotion,
  arrivalOffset = 0,
}: {
  projectName: string;
  toCheck: ProjectToCheck;
  availability: MapEvidenceAvailability;
  staleCount: number;
  comparedCount: number;
  reviewReading: boolean;
  reducedMotion: boolean;
  arrivalOffset?: number;
}) {
  const t = useTranslations("projectPages.detail");
  const [dialogOpen, setDialogOpen] = useState(false);
  const arrival = useArrival(toCheck.visible.length > 0);
  const total = toCheck.conceptCount;
  const reading = reviewReading || availability === "reading";
  const evidenceLine =
    availability === "measured" ? t("toCheckEvidenceMeasured", { stale: staleCount, measured: comparedCount })
      : availability === "reading" ? t("toCheckEvidenceReading")
        : availability === "app-only" ? t("toCheckEvidenceNeedsFolder")
          : availability === "unreadable" ? t("toCheckEvidenceUnreadable")
            : t("toCheckEvidenceNoPaths");
  // Every sentence the line can become after it starts reading; the widest count stands in for the stale one.
  const evidenceLines =
    availability === "app-only"
      ? [evidenceLine]
      : [
          t("toCheckEvidenceReading"),
          t("toCheckEvidenceMeasured", { stale: comparedCount, measured: comparedCount }),
          t("toCheckEvidenceUnreadable"),
          t("toCheckEvidenceNoPaths"),
        ];

  const firstStepByReason: Record<ToCheckReason, string> = {
    raised: t("toCheckFirstRaised"),
    "changed-since-review": t("toCheckFirstChangedSinceReview"),
    stale: t("toCheckFirstStale"),
    unverifiable: t("toCheckFirstUnverifiable"),
    "definition-missing": t("toCheckFirstNoDefinition"),
  };
  // What to do first follows the highest-ranked row; its height is held for the longest sentence.
  const firstStep = toCheck.visible[0] ? firstStepByReason[toCheck.visible[0].reason] : "";
  const firstStepLines = Object.values(firstStepByReason);
  // Slots are held while rows may still arrive; a read that settles with none gives them back.
  const settledEmpty = !reading && toCheck.visible.length === 0;

  return (
    <section data-testid="project-detail-to-check" aria-labelledby="project-detail-to-check-title" className="min-w-0">
      <SectionHeadingLine
        heading={
          <CrossFadeText
            as="h2"
            id="project-detail-to-check-title"
            testId="project-detail-to-check-heading"
            reducedMotion={reducedMotion}
            className={SECTION_HEADING_CLASS}
            text={t("toCheckHeading", { count: reviewReading && total === 0 ? "…" : total })}
          />
        }
        door={
          toCheck.rows.length > toCheck.visible.length ? (
            <button
              type="button"
              data-testid="project-detail-to-check-view-all"
              onClick={() => setDialogOpen(true)}
              className={controlClass({ shape: "link", tone: "accent", className: "touch-hit-expand tabular-nums" })}
            >
              {t("toCheckViewAll", { count: total })}
            </button>
          ) : null
        }
      />
      <CrossFadeText
        as="p"
        testId="project-detail-to-check-first"
        reducedMotion={reducedMotion}
        wrapWithin={settledEmpty ? undefined : firstStepLines}
        className={settledEmpty ? "hidden" : "mt-0.5 text-body leading-body text-[color:var(--color-text-secondary)]"}
        text={firstStep}
      />
      <ul
        data-testid="project-detail-to-check-rows"
        aria-busy={reading}
        className={cn("relative -mx-2 mt-2 flex flex-col gap-px", !settledEmpty && "min-h-[calc(3*3.5rem+2px)]")}
      >
        <AnimatePresence initial mode="popLayout">
          {toCheck.visible.map((row, index) => (
            <motion.li key={`${row.reason}:${row.nodeId}`} layout="position" className="min-w-0" {...rowMotion({ index: index + arrivalOffset, arrival, reducedMotion })}>
              <ToCheckRowLink row={row} />
            </motion.li>
          ))}
          {toCheck.visible.length === 0 && !reading ? (
            <motion.li
              key="empty"
              data-testid="project-detail-to-check-empty"
              className="px-2 py-1.5 text-pretty text-body leading-body text-[color:var(--color-text-secondary)]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: reducedMotion ? MOTION.fast : EXIT_TRANSITION }}
              transition={reducedMotion ? MOTION.fast : MOTION.base}
            >
              {t("toCheckEmpty")}
            </motion.li>
          ) : null}
        </AnimatePresence>
      </ul>
      <CrossFadeText
        as="p"
        testId="project-detail-evidence-line"
        reducedMotion={reducedMotion}
        wrapWithin={evidenceLines}
        className="mt-2 text-label leading-label text-[color:var(--color-text-tertiary)]"
        text={evidenceLine}
      />
      <ToCheckDialog open={dialogOpen} onClose={() => setDialogOpen(false)} projectName={projectName} rows={toCheck.rows} />
    </section>
  );
}

function useReasonSentence() {
  const t = useTranslations("projectPages.detail");
  const tReview = useTranslations("vaultWidgets.parts.sidebar.review");
  return (row: ToCheckRow): string => {
    switch (row.reason) {
      case "raised":
        // The agent's words, quoted under a label, so they never read as Atlas's own sentence.
        return row.note ? t("toCheckRaisedNote", { note: row.note }) : t("toCheckRaisedNoNote");
      case "changed-since-review":
        return row.reviewedBy ? tReview("changedBy", { name: row.reviewedBy }) : tReview("changedPlain");
      case "stale":
        return row.pathGone ? t("toCheckStaleGone", { path: row.path ?? "" }) : t("toCheckStaleMoved", { path: row.path ?? "" });
      case "unverifiable":
        return tReview("unverifiablePlain");
      case "definition-missing":
        return t("toCheckNoDefinition");
    }
  };
}

function useReasonMark() {
  const t = useTranslations("projectPages.detail");
  return (row: ToCheckRow): string => {
    switch (row.reason) {
      case "raised":
        return t("toCheckMarkRaised");
      case "changed-since-review":
        return t("toCheckMarkChangedSinceReview");
      case "stale":
        return row.pathGone ? t("toCheckMarkGone") : t("markStale");
      case "unverifiable":
        return t("toCheckMarkUnverifiable");
      case "definition-missing":
        return t("toCheckMarkNoDefinition");
    }
  };
}

function useRowAction() {
  const t = useTranslations("projectPages.detail");
  return (row: ToCheckRow): string => {
    switch (row.reason) {
      case "raised":
        return t("toCheckActionDecide");
      case "changed-since-review":
        return t("toCheckActionReview");
      case "stale":
        return t("toCheckActionCompare");
      case "unverifiable":
        return t("toCheckActionOpenDocument");
      case "definition-missing":
        return t("toCheckActionDefine");
    }
  };
}

/** The visible second line: a stale row shows its file with the middle cut so the file name stays. */
function reasonDetail(row: ToCheckRow, sentence: string): { text: string; mono: boolean } {
  if (row.reason === "stale" && row.path) return { text: truncateMiddlePath(row.path, PATH_CHARACTERS), mono: true };
  if (row.reason === "raised" && row.note) return { text: `“${row.note}”`, mono: false };
  if (row.reason === "definition-missing" && row.docSlug) return { text: row.docSlug, mono: true };
  return { text: sentence, mono: false };
}

function ToCheckRowLink({ row }: { row: ToCheckRow }) {
  const sentenceOf = useReasonSentence();
  const markOf = useReasonMark();
  const actionOf = useRowAction();
  const opensDocument = DOCUMENT_REASONS.has(row.reason) && row.docSlug !== null;
  const href = opensDocument ? docsVaultAddress({ slug: row.docSlug! }) : topologyFocusAddress(row.nodeId);
  const sentence = sentenceOf(row);
  const detail = reasonDetail(row, sentence);
  const action = actionOf(row);
  const id = useId();
  const labelledBy = [`${id}-name`, row.domainName ? `${id}-domain` : null, `${id}-reason`].filter(Boolean).join(" ");
  return (
    <Link
      {...href}
      data-testid="project-detail-to-check-row"
      data-reason={row.reason}
      aria-labelledby={labelledBy}
      aria-describedby={`${id}-action`}
      title={row.path ?? undefined}
      className={ROW_CLASS}
    >
      <OntologyMapKindGlyph kind={row.kind} size={ICON_SIZE.sm} className="shrink-0 self-start mt-1" />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <span id={`${id}-name`} title={row.name} className="min-w-0 truncate text-body text-[color:var(--color-text-primary)]">
            {row.name}
          </span>
          {row.domainName ? (
            <span id={`${id}-domain`} title={row.domainName} className="min-w-0 shrink truncate text-label text-[color:var(--color-text-tertiary)]">
              {row.domainName}
            </span>
          ) : null}
        </span>
        <span aria-hidden className="flex min-w-0 items-center gap-2">
          <ConceptMark tone="warning" label={markOf(row)} />
          <span className={detail.mono ? "min-w-0 truncate font-mono text-label leading-label text-[color:var(--color-text-secondary)]" : "min-w-0 truncate text-label leading-label text-[color:var(--color-text-secondary)]"}>
            {detail.text}
          </span>
        </span>
        <span id={`${id}-reason`} className="sr-only">
          {sentence}
        </span>
      </span>
      <span
        id={`${id}-action`}
        data-testid="project-detail-to-check-action"
        className="shrink-0 whitespace-nowrap text-label leading-label text-[color:var(--color-indigo-accent)] group-hover/row:underline"
      >
        {action}
      </span>
    </Link>
  );
}

function ToCheckDialog({
  open,
  onClose,
  projectName,
  rows,
}: {
  open: boolean;
  onClose: () => void;
  projectName: string;
  rows: readonly ToCheckRow[];
}) {
  const t = useTranslations("projectPages.detail");
  return (
    <Dialog
      open={open}
      onClose={onClose}
      labelledBy="project-detail-to-check-dialog-title"
      size="md"
      testId="project-detail-to-check-dialog"
      className="flex max-h-[calc(100dvh-var(--chrome-inset)*2)] flex-col"
    >
      <h2 id="project-detail-to-check-dialog-title" className={SECTION_HEADING_CLASS}>
        {t("toCheckDialogTitle", { project: projectName })}
      </h2>
      <DialogBody className="mt-3 space-y-5 overscroll-contain pb-4">
        <ToCheckDialogGroups rows={rows} />
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" size="sm" onClick={onClose} className="atlas-touch-floor">
          {t("previewClose")}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}

function ToCheckDialogGroups({ rows }: { rows: readonly ToCheckRow[] }) {
  const t = useTranslations("projectPages.detail");
  const tReview = useTranslations("vaultWidgets.parts.sidebar.review");
  const groupHeading: Record<ToCheckReason, (count: number) => string> = {
    raised: (count) => tReview("raisedHeader", { count }),
    "changed-since-review": (count) => tReview("changedHeader", { count }),
    stale: (count) => t("toCheckGroupStale", { count }),
    unverifiable: (count) => tReview("unverifiableHeader", { count }),
    "definition-missing": (count) => t("toCheckGroupNoDefinition", { count }),
  };
  return groupRowsByReason(rows).map((group) => (
    <section key={group.reason} aria-label={groupHeading[group.reason](group.rows.length)}>
      <h3 className="text-body font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-secondary)]">
        {groupHeading[group.reason](group.rows.length)}
      </h3>
      <ul className="-mx-2 mt-1.5 flex flex-col gap-px">
        {group.rows.slice(0, DIALOG_ROWS_PER_REASON).map((row) => (
          <li key={`${row.reason}:${row.nodeId}`} className="min-w-0">
            <ToCheckRowLink row={row} />
          </li>
        ))}
      </ul>
      {group.rows.length > DIALOG_ROWS_PER_REASON ? (
        <p className="mt-1.5 text-label text-[color:var(--color-text-tertiary)]">
          {t("toCheckDialogMore", { count: group.rows.length - DIALOG_ROWS_PER_REASON })}
        </p>
      ) : null}
    </section>
  ));
}
