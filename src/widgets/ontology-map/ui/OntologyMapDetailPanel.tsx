import { VaultConflictError } from "@/entities/vault-session";
import { useChangedSinceReviewLine } from "@/features/vault-ontology";
import {
  Fragment,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AlignLeft,
  Copy,
  FileText,
  GitBranch,
  Orbit,
  PencilLine,
  Plus,
  Trash2,
} from "lucide-react";
import { useTranslations } from "use-intl";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { useHeldValue } from "@/shared/lib/render-timing/use-presence";
import { caretAfterText } from "@/shared/lib/focus-intent/caret-after-text";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { useWordsOverFile } from "@/shared/lib/edit-provenance/words-over-file";
import { closeKeepingUnsavedText, useUnsavedText } from "@/shared/lib/navigation/unsaved-text";
import { useRowDisclosure } from "@/shared/lib/list-rows/use-row-disclosure";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { Button, Surface, SummaryFreshnessRow, Textarea } from "@/shared/ui";
import { controlClass } from "@/shared/ui/control-class";
import { Link } from "@/shared/ui/routing/link";
import { CopyWords, GoneFileNote, useSaysGone } from "@/shared/ui/fields/gone-file";
import { Input } from "@/shared/ui/fields/input";
import { OutsideChangeChoice, useSaveOverLabel } from "@/shared/ui/fields/outside-change-choice";
import { transientSurface } from "@/shared/ui/surfaces/transient-surface";
import { CodeLinkRow, isCodeLinkShown } from "./detail-panel/CodeLinkRow";
import { CodeRow } from "./detail-panel/CodeRow";
import { ConceptLinks, TicketsInFooter, useTicketsLink } from "./detail-panel/ConceptLinks";
import { type DetailActionItem, DetailActionMenu } from "./detail-panel/DetailActionMenu";
import { IdentityZone } from "./detail-panel/IdentityZone";
import {
  countReasonsMissing,
  type JudgmentAction,
  type JudgmentItem,
  JudgmentZone,
  type PanelEmphasis,
} from "./detail-panel/JudgmentZone";
import { MeaningZone } from "./detail-panel/MeaningZone";
import { footerMenus } from "./detail-panel/footer-menus";
import { PanelFooter, panelActionClass } from "./detail-panel/PanelFooter";
import { ProjectSourceRemedy } from "./detail-panel/ProjectSourceRemedy";
import { ProjectSourcePendingRows, ProjectSourceStatusIcon } from "./detail-panel/project-source-status";
import { RelationsZone } from "./detail-panel/RelationsZone";
import type { ConceptEditMode, OntologyMapDetailPanelProps } from "./detail-panel/detail-panel-props";

/** Another concept takes this panel, and the text in its field, away. */
const REPLACED_BY = ["p"] as const;
const EDIT_TRIGGER = '[data-testid="map-detail-panel-edit-menu-trigger"]';

/**
 * The compact concept panel (`docs/features/map/node-detail-actions.md`). Its first screen answers
 * what this is, what moves if it changes, and whether a person must settle something first; it
 * holds at most one emphasised thing, named on its root as `data-panel-emphasis`.
 */
export function OntologyMapDetailPanel({
  nodeId,
  title,
  kind,
  owner,
  definition,
  definitionUnread = false,
  review,
  waiting = null,
  summaryStaleness = null,
  untoldSummary = null,
  powered,
  groups,
  reach = null,
  updatedAtLabel = null,
  mtimeConflict = false,
  handoffText,
  documentAddress,
  meaningEditAddress,
  labels,
  onSelectConnection,
  onHoverConnection,
  onHoverEvidence,
  onCopyHandoff,
  onEditRelations,
  onCreateLinked,
  onRename,
  onSaveDescription,
  documentLost = false,
  undocumented = false,
  unreadableDocument = null,
  deleteConcept,
  askedEdit = null,
  onAskedEditTaken,
  onAskAgent,
  featureActions = [],
  codeRow,
  codeLink = null,
  waysOut = null,
  suppressPrimaryAction = false,
  onClose,
  closeButtonRef,
  onEnterRealm,
  onOpenFullDetail,
  open,
  onExited,
  className,
  showHandoff = true,
  projectSource = null,
  projectSourceLoading = false,
  onProjectSourceAction,
  projectSourceBusy = false,
  projectSourceError = null,
  projectSourceProposal = null,
  onProjectSourceConfirmProposal,
}: OntologyMapDetailPanelProps) {
  const tPanel = useTranslations("conceptPanel");
  const tReview = useTranslations("vaultWidgets.parts.sidebar.review");
  const changedLine = useChangedSinceReviewLine();
  const tEdit = useTranslations("conceptPanel.edit");
  const [editMode, setEditMode] = useState<ConceptEditMode | null>(askedEdit);
  // Asked from the map's own menu: taken while rendering, then handed back so the next opening is not asked.
  const [takenEdit, setTakenEdit] = useState(askedEdit);
  if (askedEdit !== takenEdit) {
    setTakenEdit(askedEdit);
    if (askedEdit) setEditMode(askedEdit);
  }
  useEffect(() => {
    if (askedEdit) onAskedEditTaken?.();
  }, [askedEdit, onAskedEditTaken]);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const focusIntent = useFocusIntent();
  // The field or question that closes held the keyboard, so the menu that opened it takes it back.
  const endEdit = () => {
    setEditMode(null);
    focusIntent.focus(() => panelRef.current?.querySelector<HTMLElement>(EDIT_TRIGGER));
  };
  const isProject = kind === "project";
  const isDocument = kind === "document";
  const showProjectSource = isProject && projectSource !== null;
  /**
   * The layout is decided by the kind, not by when `projectSource` arrives, so the panel does not
   * rebuild itself when the receipt lands. Until then its place is held by its heading and a pending
   * line (`ProjectSourcePendingRows`).
   */
  const projectSourcePending = isProject && projectSource === null && projectSourceLoading;
  const projectLayout = showProjectSource || projectSourcePending;
  /** The remedy block stands beside the diagnosis and appears only when there is a gap. */
  const showSourceRemedy = Boolean(
    showProjectSource
    && projectSource.topGap
    && labels.sourceAction
    && onProjectSourceAction,
  );
  /*
   * The remedy arrives after the panel opens (the vault root is measured first), so it pushes its
   * siblings with the shared in-flow disclosure (`.ai-row-disclosure`) instead of jolting them.
   */
  const {
    mounted: remedyMounted,
    boxRef: remedyBoxRef,
    contentRef: remedyContentRef,
  } = useRowDisclosure(showSourceRemedy);
  /*
   * The diagnosis above the remedy arrives the same way, and its text is held through the exit so
   * a gap that closes leaves as itself, not as "no follow-up needed".
   */
  const showSourceGap = Boolean(showProjectSource && projectSource.topGap && labels.sourceGap);
  const heldSourceGap = useHeldValue(showSourceGap ? labels.sourceGap : null);
  const {
    mounted: gapMounted,
    boxRef: gapBoxRef,
    contentRef: gapContentRef,
  } = useRowDisclosure(showSourceGap);
  /** Beside an agent panel the handoff copy is a detour, so it waits in the More menu. */
  const handoffStandsBesideStatus = Boolean(
    showProjectSource && projectSource.nextAction.id === "use_current_evidence" && !onAskAgent,
  );
  const sourceActionStandsBesideStatus = Boolean(
    labels.sourceAction
    && !showSourceRemedy
    && (projectSource?.nextAction.id !== "use_current_evidence" || handoffStandsBesideStatus),
  );
  const showInlineHandoff = showHandoff && !handoffStandsBesideStatus;
  const [actionMenu, setActionMenu] = useState<"edit" | "more" | null>(null);

  const openDocument: JudgmentAction | undefined = documentAddress
    ? { label: labels.actionDocument, emphasis: "open-document", address: documentAddress }
    : undefined;
  const reasonsMissing = countReasonsMissing(kind, reach, groups);
  const summaryLine = untoldSummary === "cut" && labels.summaryHistoryCut ? (
    <Link to="/$locale/changes/" data-testid="summary-history-cut" className={controlClass({ shape: "link", size: "md", tone: "secondary" })}>
      {labels.summaryHistoryCut}
    </Link>
  ) : untoldSummary === "unread" && labels.summaryHistoryUnavailable ? (
    <span role="status" data-testid="summary-history-unavailable" className="text-[color:var(--map-panel-text-tertiary)]">
      {labels.summaryHistoryUnavailable}
    </span>
  ) : summaryStaleness && labels.summaryFreshnessPrefix && labels.summaryFreshnessLag ? (
    <SummaryFreshnessRow
      prefixLabel={labels.summaryFreshnessPrefix}
      lagLabel={labels.summaryFreshnessLag}
    />
  ) : null;
  const judgmentItems: JudgmentItem[] = [
    ...(review?.raised
      ? [{ id: "raised" as const, line: tReview("docChipRaised"), note: review.raised.note, action: openDocument }]
      : []),
    ...(waiting
      ? [{
          id: "waiting" as const,
          line: waiting.questions > 0 ? tPanel("waiting.questions", { count: waiting.questions }) : tPanel("waiting.kept"),
          action: { label: tPanel(waiting.questions > 0 ? "waiting.answer" : "waiting.decide"), emphasis: "needs-you" as const, address: waiting.address },
        }]
      : []),
    ...(review?.changedSinceReview
      ? [{ id: "changed-since-review" as const, line: changedLine(review.changedSinceReview), action: openDocument }]
      : []),
    ...(review?.unverifiable ? [{ id: "unverifiable" as const, line: tReview("unverifiablePlain") }] : []),
    ...(reasonsMissing > 0 ? [{ id: "reasons-missing" as const, line: tPanel("reasonsMissing", { count: reasonsMissing }) }] : []),
    ...(mtimeConflict && editMode !== "rename" && editMode !== "describe" ? [{ id: "edit-conflict" as const, line: <span role="status">{labels.editConflictMessage}</span>, action: openDocument }] : []),
    ...(summaryLine ? [{ id: "summary" as const, line: summaryLine }] : []),
  ];
  const lead = judgmentItems[0];
  const emphasis: PanelEmphasis = showSourceRemedy
    ? "project-source"
    : lead
      ? lead.action && !suppressPrimaryAction ? lead.action.emphasis : "judgment"
      : isDocument && documentAddress && !suppressPrimaryAction
        ? "open-document"
        : "none";

  const editActions: DetailActionItem[] = [
    ...(meaningEditAddress
      ? [{
          label: labels.actionEditRelations,
          icon: <GitBranch size={ICON_SIZE.sm} aria-hidden />,
          testId: "map-detail-panel-action-edit",
          ...(onEditRelations ? { onSelect: onEditRelations } : { address: meaningEditAddress }),
        }]
      : []),
    ...(onCreateLinked && labels.actionCreateLinked
      ? [
          {
            label: labels.actionCreateLinked,
            icon: <Plus size={ICON_SIZE.sm} aria-hidden />,
            testId: "map-detail-panel-action-create-linked",
            onSelect: onCreateLinked,
          },
        ]
      : []),
    ...(onRename
      ? [{ label: tEdit("rename"), icon: <PencilLine size={ICON_SIZE.sm} aria-hidden />, testId: "map-detail-panel-action-rename", onSelect: () => setEditMode("rename") }]
      : []),
    ...(onSaveDescription
      ? [{ label: tEdit("describe"), icon: <AlignLeft size={ICON_SIZE.sm} aria-hidden />, testId: "map-detail-panel-action-describe", onSelect: () => setEditMode("describe") }]
      : []),
    ...(deleteConcept
      ? [{ label: tEdit("delete"), icon: <Trash2 size={ICON_SIZE.sm} aria-hidden />, testId: "map-detail-panel-action-delete", onSelect: () => setEditMode("delete") }]
      : []),
  ];
  // Nothing to say between the two rules: one rule then divides the header from the relations.
  const tickets = useTicketsLink(waysOut, open);
  const hasWiki = Boolean(waysOut?.hasWikiPage && codeRow);
  const codeLinkShown = !codeRow && codeLink !== null && isCodeLinkShown(codeLink);
  const meaningEmpty = definitionUnread && !projectLayout && !codeRow;
  const moreActions: DetailActionItem[] = [
    ...(showInlineHandoff
      ? [{ label: labels.actionCopyHandoff, icon: <Copy size={ICON_SIZE.sm} aria-hidden />, testId: "map-detail-panel-action-handoff", onSelect: () => onCopyHandoff(handoffText) }]
      : []),
    ...featureActions.map(({ testId, label, lacks, icons, onOpen }) => (
      { label, lacks, icon: <icons.row size={ICON_SIZE.sm} aria-hidden />, testId: `map-detail-panel-action-${testId}`, onSelect: onOpen }
    )),
    ...(documentAddress && !isDocument
      ? [{ label: labels.actionDocument, icon: <FileText size={ICON_SIZE.sm} aria-hidden />, testId: "map-detail-panel-action-document", address: documentAddress }]
      : []),
    ...(onEnterRealm
      ? [{ label: labels.actionRealm, icon: <Orbit size={ICON_SIZE.sm} aria-hidden />, testId: "map-detail-panel-action-realm", onSelect: onEnterRealm }]
      : []),
  ];
  const menus = footerMenus(editActions, moreActions);
  /*
   * Pressing a row swaps the panel's `key`, so the row leaves without `pointerleave`; the map's
   * emphasis is cleared once on unmount through the latest callbacks.
   */
  const clearHoverRef = useRef<() => void>(() => {});
  useEffect(() => {
    clearHoverRef.current = () => {
      onHoverConnection?.(null);
      onHoverEvidence?.(null);
    };
  });
  useEffect(() => () => clearHoverRef.current(), []);

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    },
    [onClose],
  );

  return (
    /*
     * `Surface` carries the exit window. The outer box carries width only; the inner box is the
     * one scroll body, and the footer stays outside its clipping boundary. The outer box declares
     * the surface because it is the one that enters and leaves.
     */
    <Surface
      {...transientSurface("anchored")}
      open={open}
      motion="overlay"
      // A dense target shares its first paint with the camera/layout work. The
      // settle ramp keeps the reading surface's fade legible in that frame;
      // closing still uses Surface's faster exit and reduced-motion equivalent.
      style={open ? { animationDuration: 'var(--motion-settle)' } : undefined}
      onExited={onExited}
      className={[
        "w-[var(--map-panel-width)]",
        open ? "pointer-events-auto" : "pointer-events-none",
        className ?? "",
      ].join(" ")}
    >
      <div
        ref={panelRef}
        role="group"
        aria-label={title}
        data-testid="map-detail-panel"
        data-selected-node-id={nodeId}
        data-selected-node-kind={kind}
        data-selected-node-title={title}
        data-surface-role="active-node-inspector"
        data-attention-role="supporting-detail"
        data-datasheet-density="instrument"
        data-panel-emphasis={emphasis}
        data-primary-action-suppressed={suppressPrimaryAction ? "true" : undefined}
        onKeyDown={handleKeyDown}
        // The viewport cap keeps the footer in reach. `--map-inspector-max-height` is this surface's alias:
        // below `lg` it is a bottom sheet the meaning editor sharing this anchor must not inherit.
        className={[
          "flex w-full flex-col",
          "max-h-[var(--map-inspector-max-height)] overflow-hidden",
          "rounded-[var(--map-panel-radius)] border border-[color:var(--map-panel-border)]",
          "bg-[color:var(--map-panel-surface)]",
          "shadow-[var(--map-panel-shadow)]",
        ].join(" ")}
      >
        <div data-testid="map-detail-panel-body" className="min-h-0 overflow-y-auto">
          <IdentityZone
            nodeId={nodeId}
            title={title}
            kind={kind}
            owner={owner}
            review={review}
            powered={powered}
            updatedAtLabel={updatedAtLabel}
            labels={labels}
            onSelectConnection={onSelectConnection}
            onHoverConnection={onHoverConnection}
            onClose={onClose}
            closeButtonRef={closeButtonRef}
            titleEditor={
              editMode === "rename" && onRename ? (
                <InPlaceEditor
                  multiline={false}
                  label={tEdit("renameLabel")}
                  initial={title}
                  testId="map-detail-panel-rename"
                  isGone={documentLost}
                  onSave={onRename}
                  onDone={endEdit}
                />
              ) : undefined
            }
          />
          {editMode === "delete" && deleteConcept ? (
            <DeleteConfirm
              title={title}
              fileName={deleteConcept.fileName}
              referrers={deleteConcept.referrers}
              left={deleteConcept.left}
              onDelete={deleteConcept.onDelete}
              onDone={endEdit}
            />
          ) : null}

          <hr className="h-px border-0 bg-[color:var(--map-panel-zone-divider)]" />

          <JudgmentZone items={judgmentItems} />

          {meaningEmpty ? null : (
            <div className="pt-3">
              {/* The project's source receipt sits in the judgment slot. While it is read the same
                  element holds its place, so the rows arrive where they will stay and the live region
                  announcing them is the one that was already there. */}
              {projectLayout ? (
                <div className="px-[var(--map-panel-pad)] pb-3">
                  <div
                    data-testid={showProjectSource ? "map-project-source-receipt" : "map-project-source-pending"}
                    data-source-status={showProjectSource ? projectSource.status : undefined}
                    data-source-version={showProjectSource ? projectSource.contractVersion : undefined}
                    data-source-measured-at={showProjectSource ? projectSource.measuredAt ?? "unmeasured" : undefined}
                    data-source-top-gap={showProjectSource ? projectSource.topGap?.id ?? "none" : undefined}
                    data-source-action={showProjectSource ? projectSource.nextAction.id : undefined}
                    data-source-currentness={showProjectSource ? projectSource.currentness : undefined}
                    data-source-cardinality={showProjectSource ? projectSource.bindingCardinality : undefined}
                    data-source-layout="status-action-separated"
                    data-source-gap-visible={showProjectSource ? projectSource.topGap !== null : undefined}
                    aria-live="polite"
                    aria-busy={showProjectSource ? undefined : true}
                    className="flex flex-col gap-2 text-body text-[color:var(--map-panel-text-tertiary)]"
                  >
                    {labels.sourceHeading ? (
                      <span data-testid="map-project-source-heading" className="sr-only">
                        {labels.sourceHeading}
                      </span>
                    ) : null}
                    {showProjectSource ? (
                      /* Keyed apart from the pending rows, so these mount fresh and `ai-row-swap`
                         crossfades them in: the line that said "reading" becomes the answer in place. */
                      <Fragment key="read">
                        <div className="ai-row-swap flex min-w-0 items-center gap-1.5 text-[color:var(--map-panel-text-secondary)]">
                          <ProjectSourceStatusIcon status={projectSource.status} />
                          <span className="min-w-0 flex-1 truncate font-[var(--font-weight-signature)]">{labels.sourceStatus}</span>
                          {/* With no gap the next action stays quiet beside the status: nothing needs a person. */}
                          {sourceActionStandsBesideStatus ? (
                            onProjectSourceAction ? (
                              <button
                                type="button"
                                onClick={() => { void onProjectSourceAction(); }}
                                disabled={projectSourceBusy}
                                aria-busy={projectSourceBusy}
                                data-testid="map-project-source-action"
                                className={`${panelActionClass(false)} disabled:cursor-wait`}
                              >
                                {projectSourceBusy ? labels.sourceBusy ?? labels.sourceAction : labels.sourceAction}
                              </button>
                            ) : (
                              <span className="shrink-0">{labels.sourceAction}</span>
                            )
                          ) : null}
                        </div>
                      </Fragment>
                    ) : (
                      <ProjectSourcePendingRows key="pending" label={labels.sourcePending} />
                    )}
                    {/* One flex item for the diagnosis and its remedy: the column's gap is paid once,
                        and the gap line's own spacing rides inside its disclosure so it opens from zero. */}
                    <div>
                      {gapMounted ? (
                        <div
                          ref={gapBoxRef}
                          className="ai-row-disclosure"
                          data-state={showSourceGap ? "open" : "closed"}
                        >
                          <div ref={gapContentRef} className="ai-row-disclosure-body pb-2">
                            <p data-testid="map-project-source-gap" className="[overflow-wrap:anywhere] text-[color:var(--map-panel-text-secondary)]">
                              {labels.sourceGapLabel ? (
                                <span className="sr-only">{labels.sourceGapLabel}: </span>
                              ) : null}
                              {heldSourceGap}
                            </p>
                          </div>
                        </div>
                      ) : null}
                      <div
                        ref={remedyBoxRef}
                        className="ai-row-disclosure"
                        data-state={showSourceRemedy ? "open" : "closed"}
                        // It stays in the DOM while collapsing, so it is disabled immediately
                        // to keep an invisible button out of tab order and the screen reader.
                        inert={!showSourceRemedy}
                      >
                        {remedyMounted ? (
                          /* The card's 2px lead-in is padding on the measured body, not a margin, which
                             would collapse through it and let `overflow: hidden` cut the card's border. */
                          <div ref={remedyContentRef} className="ai-row-disclosure-body pt-0.5">
                            <ProjectSourceRemedy
                              why={projectSource?.nextAction.id === "remeasure_source" ? undefined : labels.sourceWhy}
                              actionLabel={labels.sourceAction}
                              busyLabel={labels.sourceBusy}
                              busy={projectSourceBusy}
                              onAction={onProjectSourceAction}
                              proposal={projectSourceProposal}
                              onConfirmProposal={onProjectSourceConfirmProposal}
                            />
                          </div>
                        ) : null}
                      </div>
                    </div>
                    {/* The failure stands under the pressed button: above the remedy it would push the
                        button from under the pointer and drop keyboard focus to `<body>`. */}
                    {projectSourceError ? (
                      <span
                        role="status"
                        data-testid="map-project-source-error"
                        className="text-[color:var(--color-status-danger)]"
                      >
                        {projectSourceError}
                      </span>
                    ) : null}
                    {showProjectSource ? (
                      <p data-testid="map-project-source-record" className="truncate text-label text-[color:var(--map-panel-text-tertiary)]">
                        {labels.sourceRecord ? <span className="sr-only">{labels.sourceRecord}: </span> : null}
                        {[labels.sourceMeasuredAt, labels.sourceKind, labels.sourceCurrentness].filter(Boolean).join(" · ")}
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {editMode === "describe" && onSaveDescription ? (
                <InPlaceEditor
                  multiline
                  label={tEdit("describeLabel")}
                  initial={definition ?? ""}
                  testId="map-detail-panel-describe"
                  isGone={documentLost}
                  onSave={onSaveDescription}
                  onDone={endEdit}
                />
              ) : definitionUnread ? null : (
                <MeaningZone
                  definition={definition}
                  undocumented={undocumented}
                  unreadable={unreadableDocument ? { address: unreadableDocument, label: labels.actionDocument } : null}
                  onWrite={undocumented && onSaveDescription ? () => setEditMode("describe") : undefined}
                />
              )}
            </div>
          )}

          <div className={codeRow || codeLinkShown ? "pb-3" : undefined}>
            {codeRow ? <CodeRow row={codeRow} /> : codeLinkShown ? <CodeLinkRow link={codeLink} /> : null}
            {waysOut && hasWiki ? <ConceptLinks slug={waysOut.slug} tickets={tickets} isBelowNote={Boolean(codeRow?.changedEvidence)} /> : null}
          </div>

          {meaningEmpty && judgmentItems.length === 0 ? null : (
            <hr className="h-px border-0 bg-[color:var(--map-panel-zone-divider)]" />
          )}

          <RelationsZone
            kind={kind}
            reach={reach}
            groups={groups}
            labels={labels}
            onSelectConnection={onSelectConnection}
            onHoverConnection={onHoverConnection}
            onOpenFullDetail={onOpenFullDetail}
          />
        </div>
        <PanelFooter
          labels={labels}
          before={waysOut && !hasWiki && tickets ? <TicketsInFooter slug={waysOut.slug} tickets={tickets} /> : null}
          onAskAgent={onAskAgent}
          documentAction={isDocument && documentAddress ? { address: documentAddress, filled: !lead && emphasis === "open-document" } : null}
          onOpenFullDetail={onOpenFullDetail}
          menus={
            <>
              {isDocument ? null : (
                <DetailActionMenu
                  label={labels.actionEditMenu}
                  triggerTestId="map-detail-panel-edit-menu-trigger"
                  menuTestId="map-detail-panel-edit-menu"
                  open={actionMenu === "edit"}
                  onOpenChange={(next) => setActionMenu(next ? "edit" : null)}
                  items={menus.edit}
                />
              )}
              <DetailActionMenu
                label={labels.actionMore}
                triggerTestId="map-detail-panel-more-menu-trigger"
                menuTestId="map-detail-panel-more-menu"
                iconOnly
                open={actionMenu === "more"}
                onOpenChange={(next) => setActionMenu(next ? "more" : null)}
                items={menus.more}
              />
            </>
          }
        />
      </div>
    </Surface>
  );
}

/** A name is retyped, so it opens selected; a paragraph is written on, and one keystroke over a selected one would replace it all. */
const selectText = (field: HTMLInputElement | null) => field?.select();

/** One field that saves on Enter and leaves on Escape; the panel stays where it is. */
function InPlaceEditor({
  multiline,
  label,
  initial,
  testId,
  isGone,
  onSave,
  onDone,
}: {
  multiline: boolean;
  label: string;
  initial: string;
  testId: string;
  /** The document's file left the folder while the field was open. */
  isGone: boolean;
  onSave: (value: string) => Promise<void>;
  onDone: () => void;
}) {
  const t = useTranslations("conceptPanel.edit");
  const [saving, setSaving] = useState(false);
  const words = useWordsOverFile({ text: initial }, saving);
  const value = words.values.text;
  const setValue = (text: string) => words.set({ text });
  const hasClash = words.clashes.length > 0;
  const releaseUnsaved = useUnsavedText(words.isDirty, REPLACED_BY);
  const saveLabel = useSaveOverLabel(hasClash, t("save"));
  const saysGone = useSaysGone(isGone);
  const save = async () => {
    if (saving || saysGone || (!multiline && !value.trim())) return;
    setSaving(true);
    try {
      await onSave(value);
      // Words put aside are in no file, so closing on them asks first.
      if (!words.isAside) releaseUnsaved();
      closeKeepingUnsavedText(onDone, () => setSaving(false));
    } catch {
      setSaving(false);
    }
  };
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeKeepingUnsavedText(onDone);
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && !isImeComposing(event)) {
      event.preventDefault();
      // Over a text the person has not seen, only the button that says so saves.
      if (!hasClash) void save();
    }
  };
  const fieldProps = {
    label,
    className: "w-full",
    value,
    autoFocus: true,
    disabled: saving,
    onKeyDown: handleKeyDown,
    "data-testid": testId,
  };
  return (
    <div data-testid={`${testId}-editor`} className="flex flex-col gap-2 px-[var(--map-panel-pad)] pb-3">
      {multiline ? (
        <Textarea {...fieldProps} ref={caretAfterText} rows={3} autoGrow maxRows={8} onChange={(event) => setValue(event.target.value)} />
      ) : (
        <Input {...fieldProps} ref={selectText} autoComplete="off" onChange={(event) => setValue(event.target.value)} />
      )}
      <OutsideChangeChoice hasClash={hasClash} isAside={words.isAside} onShowFile={words.showFile} onBackToMine={words.backToMine} />
      {saysGone ? <GoneFileNote testId={`${testId}-gone`} /> : null}
      <div className="flex items-center justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onDone} disabled={saving}>
          {t("cancel")}
        </Button>
        {saysGone ? (
          <CopyWords text={value} testId={`${testId}-copy`} />
        ) : (
          <Button variant="primary" size="sm" onClick={() => void save()} busy={saving} busyLabel={t("saving")} data-testid={`${testId}-save`}>
            {saveLabel}
          </Button>
        )}
      </div>
    </div>
  );
}

const DELETE_FACT = "text-label leading-label text-[color:var(--map-panel-text-tertiary)]";

type NamedDocument = { slug: string; title: string };

function NamedList({ rows, testId }: { rows: readonly NamedDocument[]; testId: string }) {
  const t = useTranslations("conceptPanel.edit");
  const shown = rows.slice(0, 5);
  return (
    <ul data-testid={testId} className="flex flex-col gap-0.5 text-label text-[color:var(--map-panel-text-secondary)]">
      {shown.map((row) => (
        <li key={row.slug} className="truncate">
          {row.title}
        </li>
      ))}
      {rows.length > shown.length ? (
        <li className="text-[color:var(--map-panel-text-quaternary)]">{t("deleteMore", { count: rows.length - shown.length })}</li>
      ) : null}
    </ul>
  );
}

/** Names what still points here, and what stays without its parent, before the file goes; the toast's Undo brings it back. */
function DeleteConfirm({
  title,
  fileName,
  referrers,
  left,
  onDelete,
  onDone,
}: {
  title: string;
  fileName: string;
  referrers: readonly NamedDocument[];
  left: readonly NamedDocument[];
  onDelete: () => Promise<void>;
  onDone: () => void;
}) {
  const t = useTranslations("conceptPanel.edit");
  const [deleting, setDeleting] = useState(false);
  // Held from the question on: it deletes the version shown then, not one written while the question stood open.
  const [deleteAsked] = useState(() => onDelete);
  const confirm = async () => {
    setDeleting(true);
    try {
      await deleteAsked();
    } catch (error) {
      if (error instanceof VaultConflictError) onDone();
      else setDeleting(false);
    }
  };
  return (
    <div
      role="alertdialog"
      aria-label={t("deleteTitle", { title })}
      data-testid="map-detail-panel-delete-confirm"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onDone();
      }}
      className="mx-[var(--map-panel-pad)] mb-3 flex flex-col gap-2 rounded-[var(--chrome-radius-inner)] border border-[color:var(--map-panel-divider)] p-3"
    >
      <p className="text-body font-[var(--font-weight-strong)] text-[color:var(--map-panel-text-primary)]">{t("deleteTitle", { title })}</p>
      {referrers.length > 0 || left.length === 0 ? (
        <p className={DELETE_FACT}>{referrers.length > 0 ? t("deleteReferrers", { name: fileName, count: referrers.length }) : t("deleteNoReferrers")}</p>
      ) : null}
      {referrers.length > 0 ? <NamedList rows={referrers} testId="map-detail-panel-delete-referrers" /> : null}
      {left.length > 0 ? (
        <>
          <p className={DELETE_FACT}>{t("deleteLeft", { count: left.length })}</p>
          <NamedList rows={left} testId="map-detail-panel-delete-left" />
        </>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onDone} disabled={deleting} autoFocus>
          {t("cancel")}
        </Button>
        <Button
          variant="danger"
          size="sm"
          onClick={() => void confirm()}
          disabled={deleting}
          data-confirm-step
          data-testid="map-detail-panel-delete-confirm-button"
        >
          {t("deleteConfirm")}
        </Button>
      </div>
    </div>
  );
}
