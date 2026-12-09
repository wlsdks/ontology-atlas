import { useId } from "react";
import { useTranslations } from "use-intl";
import { Link } from '@/shared/ui/routing/link';
import { Button, Dialog, DialogBody, DialogFooter, OntologyMapKindGlyph } from "@/shared/ui";
import { truncateMiddlePath } from "@/shared/lib/concept-display/truncate-middle-path";
import { controlClass } from "@/shared/ui/control-class";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { groupRowsByReason, type ToCheckReason, type ToCheckRow } from "../../model/project-to-check";
import { toCheckRowAddress } from "./to-check-address";
import { SECTION_HEADING_CLASS } from "./now-parts";

const DIALOG_ROWS_PER_REASON = 100;
const PATH_CHARACTERS = 48;

const ROW_CLASS = controlClass({
  shape: "row",
  size: "md",
  tone: "secondary",
  hoverSurface: "lift",
  hoverInk: "strong",
  className: "group/row h-14 w-full gap-3 px-2 py-1.5",
});

/** A reason named in words beside its row, as the dialog lists every row to check. */
function ReasonLabel({ label }: { label: string }) {
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-micro border border-[color:var(--color-border-soft)] px-1.5 text-label leading-label text-[color:var(--color-status-warning)]">
      {label}
    </span>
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
        return row.pathGone ? `${t("toCheckMarkGone")}: ${row.path ?? ""}` : `${t("legendStale")}: ${row.path ?? ""}`;
      case "unverifiable":
        return tReview("unverifiablePlain");
      case "definition-missing":
        return t("toCheckNoDefinition");
    }
  };
}

export function useReasonMark() {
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

/** What pressing a row's action does, said on the action; it goes where `toCheckRowAddress` points. */
export function useRowAction() {
  const t = useTranslations("projectPages.detail");
  return (row: ToCheckRow): string => {
    switch (row.reason) {
      case "raised":
        return t("toCheckActionDecide");
      case "changed-since-review":
        return t("toCheckActionReview");
      case "stale":
        return row.docSlug !== null ? t("toCheckActionReview") : t("toCheckActionCompare");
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
  const href = toCheckRowAddress(row);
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
          <ReasonLabel label={markOf(row)} />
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

export function ToCheckDialog({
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

/** A reason's group header with its count, the same words in the list and in the dialog. */
export function useReasonHeading(): Record<ToCheckReason, (count: number) => string> {
  const t = useTranslations("projectPages.detail");
  const tReview = useTranslations("vaultWidgets.parts.sidebar.review");
  return {
    raised: (count) => tReview("raisedHeader", { count }),
    "changed-since-review": (count) => tReview("changedHeader", { count }),
    stale: (count) => t("toCheckGroupStale", { count }),
    unverifiable: (count) => tReview("unverifiableHeader", { count }),
    "definition-missing": (count) => t("toCheckGroupNoDefinition", { count }),
  };
}

function ToCheckDialogGroups({ rows }: { rows: readonly ToCheckRow[] }) {
  const t = useTranslations("projectPages.detail");
  const groupHeading = useReasonHeading();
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
