import { useMemo, useState } from "react";
import { Link } from '@/shared/ui/routing/link';
import { useTranslations } from "use-intl";

import { useFailureSentence } from "@/shared/lib/failures/use-failure-sentence";
import type { FailureCopy } from "@/shared/lib/failures/use-failure-sentence";
import { PencilLine } from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { type Project } from "@/entities/project";
import { isStarterProjectDescription } from "@/entities/docs-vault";
import {
  projectNoteOfManifest,
  VaultConflictError,
  useArrivingVaultIdentityScope,
  useLocalVault,
  useVaultSessionIdentityScope,
} from "@/entities/vault-session";
import { useManualWriteUndo } from "@/features/manual-write-undo";
import {
  type ProjectFrontmatterPatch,
  useProjectMutations,
} from "@/features/project-data-source";
import { useBodyScrollLock } from '@/shared/lib/overlays/use-body-scroll-lock';
import { useDialogFocusTrap } from '@/shared/lib/overlays/use-dialog-focus-trap';
import { Button, CloseButton, Surface, Textarea, controlClass, useToast } from "@/shared/ui";
import { josa } from '@/shared/lib/locale-text/ko-josa';
import { fieldClass } from '@/shared/ui/control-class';
import { OutsideChangeChoice, useSaveOverLabel } from '@/shared/ui/fields/outside-change-choice';
import { useWordsOverFile } from '@/shared/lib/edit-provenance/words-over-file';
import type { AppAddress } from "@/shared/lib/navigation/app-address";
import { CopyWords, GoneFileNote, wordsUnderLabels } from "@/shared/ui/fields/gone-file";
import { useUnsavedText } from "@/shared/lib/navigation/unsaved-text";

interface Props {
  project: Project;
  isGone?: boolean;
  documentNewAddress?: AppAddress | null;
  settingsAddress?: AppAddress | null;
  triggerVariant?: "ghost" | "outline";
  /** The localized name the page shows, so the hint says which key holds it; the field edits the title. */
  displayName?: string | null;
  displayLocale?: string;
}

interface QuickEditValues {
  name: string;
  description: string;
  owner: string;
  tags: string;
}

/** An edit of a project's keys takes no document away, so its Undo makes none leave or come back. */
const NOTHING_LEAVES = () => () => undefined;
const NOTHING_CHOSEN = () => undefined;

/** Query keys that put another project, or the full editor, in this page's place. */
const REPLACED_BY = ["slug", "mode"] as const;

const QUICK_EDIT_TITLE_ID = "project-quick-edit-title";

const DESCRIPTION_ID = "project-quick-edit-description";
const DESCRIPTION_LABEL_ID = `${DESCRIPTION_ID}-label`;
/** Past this the field scrolls, so the owner and the tags under it stay within reach. */
const DESCRIPTION_MAX_ROWS = 10;

const FIELD_INPUT_CLASS = fieldClass({ size: "lg", className: "mt-1.5 w-full" });

const TERTIARY_LINK_CLASS = controlClass({
  shape: "link",
  className:
    "touch-hit-expand text-body underline-offset-2 hover:text-[color:var(--color-indigo-accent)] hover:underline",
});

function FieldLabel({
  children,
  optional,
}: {
  children: React.ReactNode;
  optional?: string;
}) {
  return (
    <span className="flex items-baseline gap-1.5">
      <span className="text-label font-[var(--font-weight-signature)] text-[color:var(--color-text-secondary)]">
        {children}
      </span>
      {optional ? (
        <span className="text-caption text-[color:var(--color-text-quaternary)]">
          {optional}
        </span>
      ) : null}
    </span>
  );
}

function QuickEditDrawerFrame({
  open,
  onClose,
  ariaCloseOverlay,
  children,
}: {
  open: boolean;
  onClose: () => void;
  ariaCloseOverlay: string;
  children: React.ReactNode;
}) {
  // This frame mounts only after Surface has mounted, so the focus hook can always
  // bind to the actual drawer rather than seeing its ref as null in the parent.
  useBodyScrollLock(open);
  const dialogRef = useDialogFocusTrap<HTMLElement>({
    open,
    onEscape: onClose,
    initialFocus: 'first',
  });

  return (
    <>
      <button
        type="button"
        aria-label={ariaCloseOverlay}
        className="absolute inset-0 bg-[var(--color-scrim-a58)]"
        onClick={onClose}
      />
      <section
        ref={dialogRef}
        // eslint-disable-next-line no-restricted-syntax -- an edge drawer; Dialog has no edge variant yet
        role="dialog"
        aria-modal="true"
        aria-labelledby={QUICK_EDIT_TITLE_ID}
        tabIndex={-1}
        className="absolute right-0 top-0 flex h-full w-full max-w-[30rem] flex-col border-l border-[color:var(--color-divider)] bg-[color:var(--color-panel)] shadow-[var(--shadow-elevation-dock-side)] focus:outline-none"
      >
        {children}
      </section>
    </>
  );
}

function toQuickEditValues(project: Project): QuickEditValues {
  return {
    name: project.name,
    // The starter's English boilerplate description starts empty, so nobody deletes it first.
    description: isStarterProjectDescription(project.description)
      ? ""
      : project.description,
    owner: project.owner ?? "",
    tags: project.tags.join(", "),
  };
}

function toProjectPatch(values: QuickEditValues): ProjectFrontmatterPatch {
  const tags = values.tags
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
  return {
    name: values.name.trim(),
    description: values.description.trim() || null,
    owner: values.owner.trim() || null,
    tags: tags.length > 0 ? tags : null,
  };
}

export function ProjectQuickEditPanel({
  project,
  isGone = false,
  documentNewAddress,
  settingsAddress,
  triggerVariant = "ghost",
  displayName = null,
  displayLocale,
}: Props) {
  const t = useTranslations("settings.quickEdit");
  const tDetail = useTranslations("projectPages.detail");
  const failureSentence = useFailureSentence();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const words = useWordsOverFile(toQuickEditValues(project), pending);
  const { values, opened: baseline, isDirty: hasChanges } = words;
  const hasClash = words.clashes.length > 0;
  // Another project in the same page brings its own words.
  const [shownSlug, setShownSlug] = useState(project.slug);
  if (shownSlug !== project.slug) {
    setShownSlug(project.slug);
    words.reset();
  }
  /* Panel-written refusals have a null `detail`; a rejected patch carries the vault layer's English. */
  const [error, setError] = useState<FailureCopy | null>(null);
  const toast = useToast();
  const { patchProject } = useProjectMutations();
  const vault = useLocalVault("fileHandles", "handle", "manifest");
  const noteSlug = projectNoteOfManifest(vault.manifest, project.slug)?.doc.slug ?? project.slug;
  // The map names the folder the same way: one Undo is kept for every screen that edits by hand.
  const sessionFolder = useVaultSessionIdentityScope();
  const folder = useArrivingVaultIdentityScope() ?? sessionFolder;
  const { runManualWrite } = useManualWriteUndo({ vault, folder, expectRemoval: NOTHING_LEAVES, chooseAgain: NOTHING_CHOSEN, toast, t: useTranslations("topology") });

  const ownWords = () => {
    const own = words.own;
    return wordsUnderLabels([
      own.name !== baseline.name ? [t("labelName"), own.name] : null,
      own.description !== baseline.description ? [t("labelDescription"), own.description] : null,
      own.owner !== baseline.owner ? [t("labelOwner"), own.owner] : null,
      own.tags !== baseline.tags ? [t("labelTags"), own.tags] : null,
    ].filter((field): field is [string, string] => field !== null));
  };

  const applyLabel = useSaveOverLabel(hasClash, t("apply"));

  const showsLocalizedName = Boolean(displayName && displayName !== project.name);

  // Closing the drawer keeps the text; leaving the page would not. Staying with it shows it again.
  useUnsavedText(hasChanges, REPLACED_BY, { resume: () => setOpen(true) });

  const changedLabels = useMemo(() => {
    const labels: string[] = [];
    if (values.name !== baseline.name) labels.push(t("labelName"));
    if (values.description !== baseline.description) labels.push(t("labelDescription"));
    if (values.owner !== baseline.owner) labels.push(t("labelOwner"));
    if (values.tags !== baseline.tags) labels.push(t("labelTags"));
    return labels;
  }, [baseline, t, values]);

  const handleChange = (key: keyof QuickEditValues, value: string) => {
    words.set({ [key]: value });
    setError(null);
  };

  const handleReset = () => {
    words.reset();
    setError(null);
  };

  const handleSubmit = async () => {
    const nextPatch = toProjectPatch(values);

    if (!nextPatch.name?.trim()) {
      setError({ sentence: t("errorEmpty"), detail: null });
      return;
    }

    setPending(true);
    setError(null);

    try {
      const message = t("noticeApplied", { labels: changedLabels.join(", ") });
      const wrote = await runManualWrite({
        slug: noteSlug,
        name: nextPatch.name,
        message,
        write: () => patchProject(project.slug, nextPatch),
      });
      words.saved(words.values);
      // The page behind already shows the new words, so the drawer goes and the way back stays.
      if (words.holdsOnly(words.values)) setOpen(false);
      if (!wrote) toast.show(message, "success");
    } catch (submitError) {
      const reason = failureSentence(submitError, t("errorGeneric"));
      setError(
        submitError instanceof VaultConflictError
          ? { sentence: tDetail("saveErrorConflict"), detail: reason.detail }
          : { sentence: `${reason.sentence} ${t("errorWordsKept")}`, detail: reason.detail },
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant={open ? "outline" : triggerVariant}
        size="sm"
        data-testid="public-quick-edit-toggle"
        onClick={(event) => {
          // Pointer activation does not focus the button in WebKit, but the modal
          // contract restores its captured opener after Escape or close.
          event.currentTarget.focus({ preventScroll: true });
          setOpen((current) => !current);
        }}
      >
        <PencilLine size={ICON_SIZE.md} aria-hidden="true" />
        {open ? t("closeLabel") : t("openLabel")}
      </Button>

      {hasChanges && !open ? (
        <p
          role="status"
          data-testid="project-quick-edit-kept"
          className="flex max-w-full flex-wrap items-center justify-end gap-x-2 text-label leading-label text-[color:var(--color-text-secondary)]"
        >
          {t("kept", { labels: changedLabels.join(", ") })}
          <button type="button" onClick={() => setOpen(true)} className={controlClass({ shape: "link", size: "sm", tone: "accent" })}>
            {t("keepEditing")}
          </button>
        </p>
      ) : null}

      {/* Surface owns the exit and `inert`; `origin` is the trigger's side; values are local, so nothing is held. */}
      <Surface
        open={open}
        origin="top right"
        data-testid="public-quick-edit-surface"
        className="fixed inset-0 z-50"
      >
        <QuickEditDrawerFrame
          open={open}
          onClose={() => setOpen(false)}
          ariaCloseOverlay={t("ariaCloseOverlay")}
        >
          <div className="flex items-center justify-between gap-4 border-b border-[color:var(--color-border-soft)] px-5 py-5">
            <h2 id={QUICK_EDIT_TITLE_ID} className="text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
              {t("title")}
            </h2>
            <CloseButton label={t("closeLabel")} onClick={() => setOpen(false)} />
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <label className="block">
              <FieldLabel>{showsLocalizedName ? t("fieldNameTitle") : t("fieldName")}</FieldLabel>
              <input
                data-testid="public-quick-edit-name"
                name="projectName"
                autoComplete="off"
                value={values.name}
                onChange={(event) => handleChange("name", event.target.value)}
                aria-describedby={showsLocalizedName ? "public-quick-edit-name-hint" : undefined}
                className={FIELD_INPUT_CLASS}
                placeholder={t("fieldNamePlaceholder")}
              />
              {showsLocalizedName ? (
                <span
                  id="public-quick-edit-name-hint"
                  data-testid="public-quick-edit-name-hint"
                  className="mt-1.5 block break-keep text-label leading-prose text-[color:var(--color-text-quaternary)]"
                >
                  {t("fieldNameDisplayHint", { name: displayName ?? "", locale: displayLocale ?? "", josa: josa(displayName ?? "", "direction") })}
                </span>
              ) : null}
            </label>

            <div>
              <label id={DESCRIPTION_LABEL_ID} htmlFor={DESCRIPTION_ID}>
                <FieldLabel>{t("fieldDescription")}</FieldLabel>
              </label>
              <Textarea
                id={DESCRIPTION_ID}
                labelledBy={DESCRIPTION_LABEL_ID}
                autoGrow
                data-testid="public-quick-edit-description"
                name="projectDescription"
                autoComplete="off"
                value={values.description}
                onChange={(event) => handleChange("description", event.target.value)}
                rows={3}
                maxRows={DESCRIPTION_MAX_ROWS}
                size="lg"
                className="mt-1.5"
                placeholder={t("fieldDescriptionPlaceholder")}
              />
            </div>

            <div className="grid gap-4 grid-cols-2">
              <label className="block">
                <FieldLabel optional={t("optionalHint")}>{t("fieldOwner")}</FieldLabel>
                <input
                  data-testid="public-quick-edit-owner"
                  name="projectOwner"
                  autoComplete="off"
                  value={values.owner}
                  onChange={(event) => handleChange("owner", event.target.value)}
                  className={FIELD_INPUT_CLASS}
                  placeholder={t("fieldOwnerPlaceholder")}
                />
              </label>

              <label className="block">
                <FieldLabel optional={t("optionalHint")}>{t("fieldTags")}</FieldLabel>
                <input
                  data-testid="public-quick-edit-tags"
                  name="projectTags"
                  autoComplete="off"
                  value={values.tags}
                  onChange={(event) => handleChange("tags", event.target.value)}
                  className={FIELD_INPUT_CLASS}
                  placeholder={t("fieldTagsPlaceholder")}
                />
              </label>
            </div>

            {isGone ? <GoneFileNote testId="public-quick-edit-gone" /> : null}
            <OutsideChangeChoice hasClash={hasClash} isAside={words.isAside} onShowFile={words.showFile} onBackToMine={words.backToMine} />
            {error && !hasClash && !isGone ? (
              <p
                role="alert"
                data-failure-detail={error.detail ?? undefined}
                className="text-body text-[color:var(--color-status-danger)]"
              >
                {error.sentence}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2 border-t border-[color:var(--color-border-soft)] px-5 py-4">
            <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
              {documentNewAddress ? (
                <Link {...documentNewAddress} className={TERTIARY_LINK_CLASS}>
                  {t("openDocument")}
                </Link>
              ) : null}
              {settingsAddress ? (
                <Link
                  {...settingsAddress}
                  data-testid="public-quick-edit-full"
                  className={TERTIARY_LINK_CLASS}
                >
                  {t("openSettings")}
                </Link>
              ) : null}
            </div>
            <div className="ml-auto flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                data-testid="public-quick-edit-reset"
                onClick={handleReset}
                disabled={!hasChanges || pending}
              >
                {t("reset")}
              </Button>
              {isGone ? <CopyWords text={ownWords()} testId="public-quick-edit-copy" /> : (
                <Button
                  type="button"
                  data-testid="public-quick-edit-apply"
                  onClick={() => void handleSubmit()}
                  busy={pending}
                  busyLabel={t("applying")}
                  disabled={!hasChanges}
                >
                  {applyLabel}
                </Button>
              )}
            </div>
          </div>
        </QuickEditDrawerFrame>
      </Surface>
    </>
  );
}
