import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useLocale, useTranslations } from "use-intl";

import { useFailureSentence } from "@/shared/lib/failures/use-failure-sentence";
import type { FailureCopy } from "@/shared/lib/failures/use-failure-sentence";
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { cn } from "@/shared/lib/cn";
import { useEditorSlug } from "@/shared/lib/vault-folder/native-vault/use-editor-slug";
import { useWordsOverFile } from "@/shared/lib/edit-provenance/words-over-file";
import { controlClass } from "@/shared/ui";
import { OutsideChangeChoice } from "@/shared/ui/fields/outside-change-choice";
import {
  computeSuggestedDependencies,
  projectDisplayName,
  wouldCreateDependencyCycle,
  type ProjectInput,
  type Project,
} from "@/entities/project";
import { useTaxonomy } from "@/features/taxonomy";
import {
  formValuesToProjectInput,
  type ProjectFormValues,
} from "../model/schema";
import { buildInitialValues, withKeptTaxonomyOption } from "../model/form-values";
import { checkProjectSubmission, errorsStillStanding, projectPlacement } from "../model/submission";
import { CreateExtras, ExtrasGroup, FormSection } from "./project-form-primitives";
import {
  CategoryStatusFields,
  DependenciesField,
  DescriptionField,
  DetailField,
  LinksField,
  NameEnField,
  NameField,
  OperationsFields,
  PROJECT_FIELD_IDS,
  SlugField,
  TagsStackFields,
  type ProjectFormBinding,
} from "./project-form-fields";
import { GoneFileNote, wordsUnderLabels } from "@/shared/ui/fields/gone-file";
import { CreateActionRow, DangerRow, EditSaveBand, StickySaveSeat } from "./project-form-action-rows";
import { ErrorBanner, WriteDisabledBanner } from "./project-form-banners";
import { ProjectFormPreview } from "./ProjectFormPreview";
import { ProjectFormSectionNav } from "./ProjectFormSectionNav";

interface Props {
  mode: "create" | "edit";
  initialProject?: Project;
  initialCategoryId?: string;
  initialStatusId?: string;
  allProjects: Project[];
  onSubmit: (
    input: ProjectInput,
    options: { behavior: "stay" | "return" },
  ) => Promise<void>;
  onCancel: () => void;
  onDelete?: () => Promise<void>;
  onDirtyChange?: (dirty: boolean) => void;
  writeDisabled?: boolean;
  /** The project's document left the folder: nothing can be saved, and the words stay to be copied. */
  isGone?: boolean;
  /** Opens a folder from the write-locked banner; injected because FSD forbids feature→feature imports. */
  openVaultAction?: ReactNode;
}

/** The fields a person writes words in, in the order of the form. */
const WORD_FIELDS = ["name", "nameEn", "description", "detail", "tagsCsv", "stackCsv", "linksText", "owner"] as const;

/** The foldable section of the edit form that holds each field a save can refuse. */
const EDIT_SECTION_OF_FIELD: Partial<Record<keyof ProjectFormValues, string>> = {
  description: "project-form-story",
  linksText: "project-form-story",
  dependencies: "project-form-network",
  startedAt: "project-form-operations",
  launchedAt: "project-form-operations",
};

const CREATE_ESSENTIAL_FIELDS = new Set<keyof ProjectFormValues>([
  "name",
  "status",
  "description",
]);

function initialSectionOpen(mode: "create" | "edit"): Record<string, boolean> {
  const edit = mode === "edit";
  return {
    "project-form-basics": true,
    "project-form-story": true,
    "project-form-network": edit,
    "project-form-operations": edit,
  };
}

export function ProjectForm({
  mode,
  initialProject,
  initialCategoryId,
  initialStatusId,
  allProjects,
  onSubmit,
  onCancel,
  onDelete,
  onDirtyChange,
  writeDisabled = false,
  isGone = false,
  openVaultAction,
}: Props) {
  const t = useTranslations("settings.projectForm");
  const locale = useLocale();
  const failureSentence = useFailureSentence();
  const reducedMotion = usePrefersReducedMotion();
  const focusIntent = useFocusIntent();
  const { categories, statuses, getCategory, getStatus, categoryLabel, statusLabel } =
    useTaxonomy();
  const initialValues = useMemo(
    () =>
      buildInitialValues({
        mode,
        initialProject,
        allProjects,
        categoryId: categories[0]?.id ?? "",
        statusId: statuses[0]?.id ?? "",
        initialCategoryId,
        initialStatusId,
      }),
    [
      allProjects,
      categories,
      initialCategoryId,
      initialProject,
      initialStatusId,
      mode,
      statuses,
    ],
  );
  const [submitting, setSubmitting] = useState(false);
  // A new project has no document yet, so its form keeps what it opened with.
  const [startedWith] = useState(initialValues);
  const words = useWordsOverFile(mode === "edit" ? initialValues : startedWith, submitting);
  const { values, opened: savedValues, isDirty } = words;
  const hasClash = words.clashes.length > 0;
  const categoryOptions = useMemo(
    () =>
      withKeptTaxonomyOption(
        // The provider picks labels for the screen locale; `category.label` itself is Korean.
        categories.map((category) => ({ value: category.id, label: categoryLabel(category.id) })),
        values.category,
        !!getCategory(values.category),
        t("fields.categoryUnspecified"),
        t("fields.categoryMissingOption", { id: values.category }),
      ),
    [categories, categoryLabel, getCategory, t, values.category],
  );
  const statusOptions = useMemo(
    () =>
      withKeptTaxonomyOption(
        statuses.map((status) => ({ value: status.id, label: statusLabel(status.id) })),
        values.status,
        !!getStatus(values.status),
        t("fields.statusUnspecified"),
        t("fields.statusMissingOption", { id: values.status }),
      ),
    [getStatus, statusLabel, statuses, t, values.status],
  );
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(mode === "edit");
  const [slugFieldOpen, setSlugFieldOpen] = useState(false);
  const [createExtrasOpen, setCreateExtrasOpen] = useState(false);
  const [refusedErrors, setRefusedErrors] = useState<
    Partial<Record<keyof ProjectFormValues, string>>
  >({});
  const [deleting, setDeleting] = useState(false);
  const [globalError, setGlobalError] = useState<FailureCopy | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const submitBehaviorRef = useRef<"stay" | "return">("stay");
  const [sectionOpen, setSectionOpen] = useState<Record<string, boolean>>(() =>
    initialSectionOpen(mode),
  );
  const toggleSection = (id: string) =>
    setSectionOpen((current) => ({ ...current, [id]: !current[id] }));
  const existingSlugSet = useMemo(
    () =>
      new Set(
        allProjects
          .map((project) => project.slug)
          .filter((slug) =>
            mode === "edit" ? slug !== initialProject?.slug : true,
          ),
      ),
    [allProjects, initialProject?.slug, mode],
  );
  const invalidDependencySlugs = useMemo(() => {
    if (!initialProject) return [];

    return allProjects
      .filter((project) =>
        wouldCreateDependencyCycle(allProjects, initialProject.slug, project.slug),
      )
      .map((project) => project.slug);
  }, [allProjects, initialProject]);
  const dependencySuggestions = useMemo(() => {
    const invalidSet = new Set(invalidDependencySlugs);
    return computeSuggestedDependencies(
      {
        slug: values.slug,
        dependencies: values.dependencies,
        description: values.description,
        detail: values.detail,
      },
      allProjects,
    ).filter((suggestion) => !invalidSet.has(suggestion.slug));
  }, [
    allProjects,
    invalidDependencySlugs,
    values.dependencies,
    values.description,
    values.detail,
    values.slug,
  ]);
  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  // Browsers show a generic message whatever `returnValue` says. A move inside the app is asked about
  // by the page, which hears `onDirtyChange`.
  useEffect(() => {
    if (!isDirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  const [sectionsMode, setSectionsMode] = useState(mode);
  if (sectionsMode !== mode) {
    setSectionsMode(mode);
    setSectionOpen(initialSectionOpen(mode));
  }

  const setValue = <K extends keyof ProjectFormValues>(
    key: K,
    v: ProjectFormValues[K],
  ) => {
    setSaveNotice(null);
    words.set({ [key]: v });
  };

  const focusField = (field: keyof ProjectFormValues) => {
    // Expand a collapsed section before focusing its field; an off-screen error is a dead end.
    const section = EDIT_SECTION_OF_FIELD[field];
    if (mode === "edit") {
      if (section) setSectionOpen((current) => ({ ...current, [section]: true }));
    } else if (field === "slug") setSlugFieldOpen(true);
    else if (!CREATE_ESSENTIAL_FIELDS.has(field)) setCreateExtrasOpen(true);
    const fieldId = PROJECT_FIELD_IDS[field];
    if (!fieldId || typeof document === "undefined") return;
    // The field lands once the section it opens has rendered.
    focusIntent.step(() => {
      const target = document.getElementById(fieldId);
      if (!(target instanceof HTMLElement)) return false;
      target.focus();
      // jsdom lacks `scrollIntoView`; focus is what matters.
      target.scrollIntoView?.({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
      return true;
    });
  };

  const slugFollowsName = mode === "create" && !slugManuallyEdited;
  const nameSlug = useEditorSlug(slugFollowsName ? values.name : "");
  // Adjusted while rendering, so the slug never draws a frame behind its answer.
  const followedSlug = slugFollowsName ? nameSlug.slug : null;
  if (followedSlug !== null && values.slug !== followedSlug) words.set({ slug: followedSlug });

  const checkValues = () => checkProjectSubmission({
    values,
    mode,
    initialProject,
    allProjects,
    existingSlugSet,
    slugManuallyEdited,
    getCategory,
    getStatus,
    t,
  });

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setGlobalError(null);
    setSaveNotice(null);
    // The slug still follows a name Rust has not answered for; the press waits for it.
    if (slugFollowsName && nameSlug.slug === null) return;
    const submitBehavior = submitBehaviorRef.current;
    const check = checkValues();
    if (!check.ok) {
      setRefusedErrors(check.errors);
      if (check.focus) focusField(check.focus);
      return;
    }
    const { data, category } = check;
    setRefusedErrors({});

    setSubmitting(true);
    try {
      const position = projectPlacement({ mode, initialProject, allProjects, category });
      const input = formValuesToProjectInput(data, position);
      await onSubmit(input, { behavior: submitBehavior });
      words.saved(values);
      if (submitBehavior === "stay") {
        setSaveNotice(
          mode === "create"
            ? t("actions.createNoticeStay")
            : t("actions.editNoticeStay"),
        );
      }
    } catch (error) {
      setGlobalError(failureSentence(error, t("validation.saveFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!onDelete) return;
    setDeleting(true);
    try {
      await onDelete();
    } catch (error) {
      setGlobalError(failureSentence(error, t("validation.deleteFailed")));
    } finally {
      setDeleting(false);
    }
  };

  const errors = errorsStillStanding(refusedErrors, checkValues);
  const form: ProjectFormBinding = { values, errors, setValue };
  const isDuplicate = Boolean(initialProject);
  const chooseBehavior = (behavior: "stay" | "return") => {
    submitBehaviorRef.current = behavior;
  };

  const slugField = (
    <SlugField
      form={form}
      mode={mode}
      slugTaken={existingSlugSet.has(values.slug) && values.slug.length > 0}
      isDuplicate={isDuplicate}
      onManualEdit={(v) => {
        setSlugManuallyEdited(true);
        setValue("slug", v);
      }}
      onRegenerate={() => setSlugManuallyEdited(false)}
    />
  );

  const shownName = initialProject && projectDisplayName(initialProject, locale);
  const localizedName = mode === "edit" && shownName && shownName !== initialProject.name ? shownName : null;
  const nameField = (
    <NameField
      form={form}
      onChange={(v) => {
        setValue("name", v);
      }}
      localizedName={localizedName}
    />
  );

  const nameEnField = <NameEnField form={form} />;

  const categoryStatusFields = (
    <CategoryStatusFields
      form={form}
      categoryOptions={categoryOptions}
      statusOptions={statusOptions}
      categoryKnown={!!getCategory(values.category)}
      statusKnown={!!getStatus(values.status)}
      withCategory={mode === "edit"}
    />
  );

  const descriptionField = <DescriptionField form={form} />;

  const detailField = <DetailField form={form} />;

  const tagsStackFields = <TagsStackFields form={form} />;

  const linksField = <LinksField form={form} />;

  const dependenciesField = (
    <DependenciesField
      form={form}
      allProjects={allProjects}
      selfSlug={mode === "edit" ? initialProject?.slug : undefined}
      invalidSlugs={invalidDependencySlugs}
      suggestions={dependencySuggestions}
    />
  );

  const operationsFields = <OperationsFields form={form} />;

  const writeDisabledBanner = (
    <WriteDisabledBanner writeDisabled={writeDisabled} openVaultAction={openVaultAction} />
  );

  const isFieldInSight = (field: keyof ProjectFormValues) => {
    if (mode === "edit") {
      const section = EDIT_SECTION_OF_FIELD[field];
      return !section || sectionOpen[section];
    }
    if (field === "slug") return slugFieldOpen;
    return CREATE_ESSENTIAL_FIELDS.has(field) || (Boolean(initialProject) && field !== "category" && createExtrasOpen);
  };
  /* An error beside its own visible field is not repeated at the top. */
  const errorsOutOfSight = Object.fromEntries(
    Object.entries(errors).filter(([field]) => !isFieldInSight(field as keyof ProjectFormValues)),
  );
  const errorBanner = <ErrorBanner globalError={globalError} errors={errorsOutOfSight} />;

  const createActionRow = (
    <CreateActionRow
      submitting={submitting}
      deleting={deleting}
      writeDisabled={writeDisabled}
      onCancel={onCancel}
      onChooseBehavior={chooseBehavior}
    />
  );

  const createForm = (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      {writeDisabledBanner}
      {errorBanner}

      <div className="flex flex-col gap-5 rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] py-5 shadow-[inset_0_1px_0_var(--color-overlay-2)] px-5">
        <div className="flex flex-col gap-2">
          {nameField}
          {slugFieldOpen ? (
            slugField
          ) : (
            /* One line, so the caption height never depends on the slug length. */
            <div className="flex items-baseline gap-2 overflow-hidden">
              <span className="shrink-0 text-label text-[color:var(--color-text-quaternary)]">
                {t("fields.slugAutoLabel")}
              </span>
              <span
                title={values.slug || undefined}
                className={cn(
                  "min-w-0 flex-1 truncate text-label text-[color:var(--color-text-tertiary)]",
                  values.slug && "font-mono",
                )}
              >
                {values.slug || t("fields.slugAutoPending")}
              </span>
              <button
                type="button"
                data-testid="project-slug-disclosure"
                onClick={() => setSlugFieldOpen(true)}
                /* Floor of 24 only; under 12px clearance below, so no touch-hit-expand. */
                className={controlClass({
                  shape: "link",
                  tone: "accent",
                  className:
                    "shrink-0 underline underline-offset-2 hover:text-[color:var(--color-text-primary)]",
                })}
              >
                {t("fields.slugEditToggle")}
              </button>
            </div>
          )}
        </div>
        {categoryStatusFields}
        {descriptionField}
      </div>

      {initialProject ? (
      <CreateExtras
        open={createExtrasOpen}
        onToggle={() => setCreateExtrasOpen((open) => !open)}
        label={t("sections.extrasLabel")}
        caption={t("sections.extrasCaption")}
        openLabel={t("sections.expandLabel")}
        closeLabel={t("sections.collapseLabel")}
      >
        <ExtrasGroup label={t("sections.storyLabel")}>
          {nameEnField}
          {detailField}
          {tagsStackFields}
          {linksField}
        </ExtrasGroup>
        <ExtrasGroup label={t("sections.networkLabel")}>{dependenciesField}</ExtrasGroup>
        <ExtrasGroup label={t("sections.operationsLabel")}>{operationsFields}</ExtrasGroup>
      </CreateExtras>
      ) : null}

      {createActionRow}
    </form>
  );

  const editForm = (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      {writeDisabledBanner}

      <StickySaveSeat>
        <EditSaveBand
          isDirty={isDirty}
          submitting={submitting}
          deleting={deleting}
          writeDisabled={writeDisabled}
          hasClash={hasClash}
          isAside={words.isAside}
          goneWords={isGone ? wordsUnderLabels(WORD_FIELDS.filter((field) => words.own[field] !== savedValues[field]).map((field) => [t(`fields.${field}`), words.own[field] ?? ""])) : null}
          onCancel={onCancel}
          onChooseBehavior={chooseBehavior}
        />
        <OutsideChangeChoice hasClash={hasClash} isAside={words.isAside} onShowFile={words.showFile} onBackToMine={words.backToMine} className="px-3 pb-2" />
        {isGone ? <GoneFileNote testId="project-form-gone" className="px-3 pb-2" /> : hasClash ? null : errorBanner}
      </StickySaveSeat>

      <ProjectFormSectionNav />

      <FormSection
        id="project-form-basics"
        label={t("sections.basicsLabel")}
        description={t("sections.basicsDetailedDescription")}
        collapsible={false}
        collapseLabel={t("sections.collapseLabel")}
        expandLabel={t("sections.expandLabel")}
      >
        {slugField}
        {nameField}
        {nameEnField}
        {categoryStatusFields}
      </FormSection>

      <FormSection
        id="project-form-story"
        label={t("sections.storyLabel")}
        description={t("sections.storyDetailedDescription")}
        isOpen={sectionOpen["project-form-story"]}
        onToggle={() => toggleSection("project-form-story")}
        helperBadge={t("sections.helperBadgeDescriptionRequired")}
        collapseLabel={t("sections.collapseLabel")}
        expandLabel={t("sections.expandLabel")}
      >
        {descriptionField}
        {detailField}
        {tagsStackFields}
        {linksField}
      </FormSection>

      <FormSection
        id="project-form-network"
        label={t("sections.networkLabel")}
        description={t("sections.networkDetailedDescription")}
        isOpen={sectionOpen["project-form-network"]}
        onToggle={() => toggleSection("project-form-network")}
        collapseLabel={t("sections.collapseLabel")}
        expandLabel={t("sections.expandLabel")}
      >
        {dependenciesField}
      </FormSection>

      <FormSection
        id="project-form-operations"
        label={t("sections.operationsLabel")}
        description={t("sections.operationsDetailedDescription")}
        isOpen={sectionOpen["project-form-operations"]}
        onToggle={() => toggleSection("project-form-operations")}
        helperBadge={t("sections.helperBadgeOptional")}
        collapseLabel={t("sections.collapseLabel")}
        expandLabel={t("sections.expandLabel")}
      >
        {operationsFields}
      </FormSection>

      {onDelete && !isGone && (
        <DangerRow projectName={values.name} submitting={submitting} deleting={deleting} onDelete={handleDelete} />
      )}
    </form>
  );

  return (
    /* `minmax(0,…)` keeps long content inside the frame; the 640px form width is a single column, not a sidebar track. */
    <div className={cn("grid grid-cols-1 gap-8", mode === "edit" ? "grid-cols-[minmax(0,1fr)_260px]" : "max-w-[var(--measure-stage-column)]")}>
      {mode === "create" ? createForm : editForm}

      {/* A new project's card preview and completeness score only restated the four fields beside them. */}
      {mode === "edit" ? (
      <ProjectFormPreview
        mode={mode}
        values={values}
        savedValues={savedValues}
        initialProject={initialProject}
        isDirty={isDirty}
        saveNotice={saveNotice}
        allProjects={allProjects}
        categoryOptions={categoryOptions}
        statusOptions={statusOptions}
      />
      ) : null}
    </div>
  );
}
