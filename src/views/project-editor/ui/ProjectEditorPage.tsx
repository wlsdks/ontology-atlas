import { useEffect, useState, type MouseEvent } from "react";
import { PAGE_FRAME_FORM, PAGE_LEDE, PAGE_TITLE } from "@/shared/ui/tokens/page-frame";
import { Link } from '@/shared/ui/routing/link';
import { useNavigate } from '@tanstack/react-router';
import { cn } from "@/shared/lib/cn";
import { addressOfText, screenPathOf, type AppAddress } from "@/shared/lib/navigation/app-address";
import { navigateWithViewTransition } from "@/shared/lib/navigation/route-view-transition";
import { ArrowLeft, ArrowUpRight, CopyPlus } from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { useLocale, useTranslations } from "use-intl";
import { ProjectForm } from "@/features/project-edit";
import {
  ProjectNoFolderError,
  useProjects,
  useProjectMutations,
} from "@/features/project-data-source";
import { VaultConflictError } from "@/entities/vault-session";
import { OpenVaultCta } from "@/features/docs-vault-local";
import {
  projectDetailAddress,
  projectDisplayName,
  type Project,
  type ProjectInput,
} from "@/entities/project";
import { useDocumentTitle } from "@/shared/lib/public-pages/use-document-title";
import { Button, Dialog, controlClass, useToast } from "@/shared/ui";
import { PageHeaderBar } from "@/shared/ui/layout/page-header-bar";

interface Props {
  mode: "create" | "edit";
  slug?: string;
  duplicateFromSlug?: string;
  initialCategoryId?: string;
  initialStatusId?: string;
  returnTo?: string;
  savedNotice?: boolean;
}

const DEFAULT_RETURN_TO = "/projects/";

const MAP_RETURN = /^\/(?:topology\/?)?(?:[?#]|$)/;

function normalizeReturnTo(returnTo?: string): string {
  if (!returnTo) return DEFAULT_RETURN_TO;
  if (
    !returnTo.startsWith("/projects") &&
    !returnTo.startsWith("/project/") &&
    !MAP_RETURN.test(returnTo)
  ) {
    return DEFAULT_RETURN_TO;
  }
  return returnTo;
}

type ReturnLabelKey = "returnToProjectDetail" | "returnToProjectsList" | "returnToMap";

function resolveReturnLabelKey(returnTo: string): ReturnLabelKey {
  if (returnTo.startsWith("/project/")) return "returnToProjectDetail";
  if (MAP_RETURN.test(returnTo)) return "returnToMap";
  return "returnToProjectsList";
}

function EditorContent({
  mode,
  slug,
  duplicateFromSlug,
  initialCategoryId,
  initialStatusId,
  returnTo,
  savedNotice,
}: Props) {
  const t = useTranslations("projectPages.editor");
  const tSelector = useTranslations("projectPages.selector");
  const locale = useLocale();
  const navigate = useNavigate({ from: '/$locale' });
  const toast = useToast();
  const projectMutations = useProjectMutations();
  const targetSlug = mode === "edit" ? slug : duplicateFromSlug;
  useDocumentTitle(
    (mode === "edit" ? t("documentTitleEdit") : t("documentTitleNew")),
  );
  const safeReturnTo = normalizeReturnTo(returnTo);
  const returnAddress = addressOfText(safeReturnTo);
  const safeReturnLabel = t(resolveReturnLabelKey(normalizeReturnTo(returnTo)));
  const publicProjectAddress = slug ? projectDetailAddress(slug) : null;
  const [project, setProject] = useState<Project | null>(null);
  const projectName = project ? projectDisplayName(project, locale) : undefined;
  const { projects: allProjects, loaded: projectsLoaded } = useProjects();
  const [isDirty, setIsDirty] = useState(false);
  const [loading, setLoading] = useState(Boolean(targetSlug));
  const [loadError, setLoadError] = useState<string | null>(null);

  const [pendingAddress, setPendingAddress] = useState<AppAddress | null>(null);

  /** Unsaved edits ask before the move; the dialog below carries it out. */
  const leaveTo = (address: AppAddress) => {
    if (isDirty) setPendingAddress(address);
    else void navigate(address);
  };

  useEffect(() => {
    if (!targetSlug) return;
    // Not before load, or a stale manifest right after a write settles on not-found.
    if (!projectsLoaded) return;

    const found = allProjects.find((p) => p.slug === targetSlug);
    if (found) {
      window.queueMicrotask(() => {
        setProject(found);
        // The empty state can precede a rehydrating vault; recover when the real project arrives.
        setLoadError(null);
        setLoading(false);
      });
      return;
    }
    if (allProjects.length > 0) {
      window.queueMicrotask(() => {
        setLoadError(mode === "edit" ? t("loadErrorEdit") : t("loadErrorDuplicate"));
        setLoading(false);
      });
    }
  }, [targetSlug, allProjects, mode, projectsLoaded, t]);

  const handleSubmit = async (
    input: ProjectInput,
    options: { behavior: "stay" | "return" },
  ) => {
    try {
      if (mode === "create") {
        await projectMutations.createProject(input);
        if (options.behavior === "stay") {
          toast.show(t("createdToast", { name: input.name }), "success");
          const detailAddress = projectDetailAddress(input.slug);
          navigateWithViewTransition(screenPathOf(detailAddress), () => void navigate({ ...detailAddress, replace: true }));
          return;
        }
      } else {
        await projectMutations.updateProject(input);
        if (options.behavior === "stay") {
          toast.show(t("savedToast", { name: input.name }), "success");
          return;
        }
      }
      toast.show(t(mode === "create" ? "createdToast" : "savedToast", { name: input.name }), "success", {
        label: t("openPublicLabel"),
        onClick: () => void navigate(projectDetailAddress(input.slug)),
      });
      void navigate(returnAddress);
    } catch (error) {
      if (error instanceof VaultConflictError) {
        throw new Error(t("vaultConflict"));
      }
      // The writeDisabled gate normally blocks this; never show the raw English message.
      if (error instanceof ProjectNoFolderError) {
        throw new Error(t("demoModeSaveFailed"));
      }
      throw error;
    }
  };

  const handleDelete = async () => {
    if (!slug) return;
    await projectMutations.deleteProject(slug);
    toast.show(t("deleteToast"), "success");
    void navigate(returnAddress);
  };

  const handleCancel = () => leaveTo(returnAddress);

  const handleNavigateWithGuard = (
    event: MouseEvent<HTMLAnchorElement>,
    address: AppAddress,
  ) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    leaveTo(address);
  };

  useEffect(() => {
    if (!isDirty) return;

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  if (loading) {
    return (
      <div className="flex min-h-full items-center justify-center">
        <p className="font-mono text-body uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]">
          {t("loadingLabel")}
        </p>
      </div>
    );
  }

  if (mode === "edit" && !slug) {
    return (
      <div className="flex min-h-full items-center justify-center">
        <div
          role="alert"
          aria-live="assertive"
          className="max-w-md text-center"
        >
          <p className="text-body-lg text-[color:var(--color-status-danger)]">
            {t("missingSlug")}
          </p>
          <Link
            {...returnAddress}
            className={controlClass({ shape: "link", tone: "accent", className: "mt-4 underline" })}
          >
            {t("backToDashboard")}
          </Link>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex min-h-full items-center justify-center">
        <div
          role="alert"
          aria-live="assertive"
          className="max-w-md text-center"
        >
          <p className="text-body-lg text-[color:var(--color-status-danger)]">
            {loadError}
          </p>
          <Link
            {...returnAddress}
            className={controlClass({ shape: "link", tone: "accent", className: "mt-4 underline" })}
          >
            {t("backToDashboard")}
          </Link>
        </div>
      </div>
    );
  }

  const pageTitle = mode === "create"
    ? duplicateFromSlug
      ? t("titleDuplicate", { name: projectName ?? duplicateFromSlug })
      : t("titleNew")
    : projectName;

  return (
    // No `shrink-0` here: `AppShell`'s body slot owns it for every page.
    <div className="flex min-h-full w-full">
      {/* Base `pb` plus `lg:pb`: `max-lg:pb-[...]` loses to `md:py-10` by stylesheet order. */}
      <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col bg-[color:var(--color-canvas)] pb-[calc(var(--topology-mobile-bottom-tab-reserve)+24px)] lg:pb-10">
      {/* The bar names the place, as on Overview's other screens; the page keeps the one h1. */}
      <PageHeaderBar
        frame="page"
        title={tSelector("headerTitle")}
        titleAs="p"
        meta={pageTitle ? (
          <span data-testid="project-editor-crumb" className="flex items-baseline gap-2 text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
            <span aria-hidden className="text-body leading-body text-[color:var(--color-text-quaternary)]">/</span>
            {pageTitle}
          </span>
        ) : null}
      />
      <div className={PAGE_FRAME_FORM}>
        <Link
          {...returnAddress}
          data-testid="project-editor-back-link"
          onClick={(event) => handleNavigateWithGuard(event, returnAddress)}
          className={controlClass({
            shape: "link",
            size: "lg",
            className:
              "touch-hit-expand gap-1.5 break-keep hover:text-[color:var(--color-text-primary)]",
          })}
        >
          <ArrowLeft size={ICON_SIZE.md} />
          {safeReturnLabel}
        </Link>

        <header className={mode === "create" ? "mt-6" : "mt-8"}>
          {mode === "edit" && (
            <p className="font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]">
              {t("eyebrowEdit")}
            </p>
          )}
          <div className={cn("mt-2 flex flex-col gap-2 md:flex-row md:items-baseline md:justify-between", mode === "create" && "max-w-[var(--measure-stage-column)]")}>
            <h1 className={PAGE_TITLE}>{pageTitle}</h1>
            {isDirty && (
              <span
                role="status"
                aria-live="polite"
                className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-[color:var(--color-amber-source-a45)] bg-[color:var(--color-amber-source-a12)] px-3 py-1 text-label text-[color:var(--color-status-warning)]"
              >
                <span
                  aria-hidden
                  className="inline-block h-1.5 w-1.5 rounded-full bg-[color:var(--color-status-warning)]"
                />
                {t("dirtyBadge")}
              </span>
            )}
          </div>
          <p className={`mt-2 max-w-xl ${PAGE_LEDE}`}>
            {mode === "create" ? t("headerSubtitleCreate") : t("headerSubtitle")}
          </p>
          <div className={mode === "edit" ? "mt-4 flex justify-start" : "hidden"}>
            <div className="flex flex-wrap gap-2">
              {mode === "edit" && slug && publicProjectAddress && (
                <Link
                  {...publicProjectAddress}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t("openPublicAria")}
                  className={controlClass({ shape: "chip", size: "lg", className: "h-9 gap-2 border-[color:var(--color-indigo-a24)] bg-[color:var(--color-indigo-a08)] hover:border-[color:var(--color-indigo-brand)] hover:bg-[color:var(--color-indigo-a12)]" })}
                >
                  <ArrowUpRight size={ICON_SIZE.md} />
                  {t("openPublicLabel")}
                </Link>
              )}
              {mode === "edit" && slug && (
                <Link
                  to="/$locale/project/new/"
                  search={{ from: slug, returnTo: safeReturnTo }}
                  data-testid="project-editor-duplicate"
                  onClick={(event) =>
                    handleNavigateWithGuard(event, {
                      to: "/$locale/project/new/",
                      search: { from: slug, returnTo: safeReturnTo },
                    })
                  }
                  className={controlClass({ shape: "chip", size: "lg", className: "h-9 gap-2 border-[color:var(--color-divider)] hover:border-[color:var(--color-indigo-brand)] hover:bg-[color:var(--color-overlay-1)]" })}
                >
                  <CopyPlus size={ICON_SIZE.md} />
                  {t("duplicateLabel")}
                </Link>
              )}
            </div>
          </div>
        </header>

        {savedNotice && mode === "edit" ? (
          <div
            role="status"
            className="mt-6 rounded-panel border border-[color:var(--color-indigo-a28)] bg-[color:var(--color-indigo-a10)] px-5 py-4 text-body-lg text-[color:var(--color-indigo-text-soft)]"
          >
            {t("savedNotice")}
          </div>
        ) : null}

        <section className={mode === "create" ? "mt-6" : "mt-10"}>
          {mode === "edit" && slug && (
            <div className="mb-6 rounded-panel border border-[color:var(--color-indigo-a18)] bg-[color:var(--color-indigo-a06)] px-5 py-4">
              <p className="font-mono text-caption uppercase tracking-[var(--tracking-caps-12)] text-[color:var(--color-indigo-accent)]">
                {t("publicCompanionEyebrow")}
              </p>
              <p className="mt-2 text-body-lg leading-title text-[color:var(--color-text-secondary)]">
                {t("publicCompanionDesc")}
              </p>
            </div>
          )}
          <ProjectForm
            mode={mode}
            initialProject={project ?? undefined}
            initialCategoryId={
              duplicateFromSlug ? undefined : initialCategoryId
            }
            initialStatusId={
              duplicateFromSlug ? undefined : initialStatusId
            }
            allProjects={allProjects}
            onSubmit={handleSubmit}
            onCancel={handleCancel}
            onDelete={mode === "edit" ? handleDelete : undefined}
            onDirtyChange={setIsDirty}
            writeDisabled={
              mode === "create" ? !projectMutations.canCreate : !projectMutations.canEdit
            }
            openVaultAction={<OpenVaultCta testId="project-write-disabled-open-folder" />}
          />
        </section>
      </div>
      </main>
      <Dialog open={pendingAddress !== null} onClose={() => setPendingAddress(null)} labelledBy="project-discard-title" size="sm" testId="project-discard-dialog">
        <h2 id="project-discard-title" className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('discardTitle')}</h2>
        <p className="mt-3 text-body text-[color:var(--color-text-secondary)]">{t('confirmDiscardChanges')}</p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" className="atlas-touch-floor" onClick={() => setPendingAddress(null)}>{t('keepEditing')}</Button>
          <Button variant="primary" className="atlas-touch-floor" onClick={() => {
            if (pendingAddress === null) return;
            const address = pendingAddress;
            setPendingAddress(null);
            setIsDirty(false);
            void navigate(address);
          }}>{t('discardAndLeave')}</Button>
        </div>
      </Dialog>
    </div>
  );
}

export function ProjectEditorPage(props: Props) {
  // Entry is never blocked; no folder rejects the write inside `useProjectMutations`.
  return (
    <EditorContent
      key={`${props.slug ?? `new-${props.mode}`}:${props.duplicateFromSlug ?? ""}`}
      {...props}
    />
  );
}
