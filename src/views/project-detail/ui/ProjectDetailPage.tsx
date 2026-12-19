import { useCallback, useEffect, useMemo, useState, type ReactNode, lazy } from "react";
import { SilentSuspense } from "@/shared/ui/fallbacks/silent-suspense";
import { Link } from '@/shared/ui/routing/link';
import { useNavigate } from '@tanstack/react-router';
import { motion } from "framer-motion";
import { Boxes, GitCommitHorizontal, LayoutGrid, Library } from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from "@/shared/ui/tokens/page-frame";
import { BrandPortrait } from "@/shared/ui/marks/moru/brand-portrait";
import { useLocale, useTranslations } from "use-intl";
import { OpenVaultCta } from "@/features/docs-vault-local";
import { useTypingShortcuts } from "@/shared/lib/keyboard/use-typing-shortcut";
import { useClaimShellKey } from "@/shared/lib/keyboard/shell-key-claims";
import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";
import { quotedLine } from "@/shared/lib/agent-request/data-block";
import { MOTION } from "@/shared/motion";
import {
  Button,
  FeatureStage,
  OntologyMapKindGlyph,
  WaitStage,
  buttonVariants,
  controlClass,
  useToast,
} from "@/shared/ui";
import { cn } from "@/shared/lib/cn";
import {
  projectEditAddress,
  projectDetailAddress,
  projectDisplayName,
  projectHasDisplayName,
  type Project,
} from "@/entities/project";
import {
  useProjects,
  useProjectMutations,
  useProjectBody,
  useProjectsDoorAddress,
  useRecordSelectedProject,
  useVaultDocs,
  useVaultManifest,
} from "@/features/project-data-source";
import { docsVaultAddress, countWikiPages, noteOfProject, type FolderProject } from "@/entities/docs-vault";
import { VaultConflictError, useLocalVaultState } from "@/entities/vault-session";
import { resolveNodeAgentTarget } from "@/entities/knowledge-graph";
import type { OpenVaultIdentity } from "@/shared/lib/open-vault/open-vault-protocol";
import { projectOfOpenVault } from "@/shared/lib/open-vault/tauri-open-vault-tree-facts";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { useChatWidth } from "@/widgets/acp-chat-panel";
import { useProjectAgent } from "../lib/use-project-agent";
import { ProjectAgentDock } from "./ProjectAgentDock";
import { useFolderAnswer, useOntologyInsight, type StaleEvidencePath } from "@/features/vault-ontology";
import { useDocumentTitle } from "@/shared/lib/public-pages/use-document-title";
import { useViewportBelow } from "@/shared/lib/use-viewport-below";
import { useFailureSentence } from "@/shared/lib/failures/use-failure-sentence";
import { resolveSubscribeUpdate } from "../model/resolve-subscribe-update";
import { resolveProjectDescription } from "../model/project-description";
import { stripDuplicateHeading } from "@/shared/lib/vault-document/strip-duplicate-heading";
import { projectHoldings, type DomainCompositionRow } from "../model/domain-composition";
import { buildDomainRelations } from "../model/domain-relations";
import { buildConnectedProjects, findRelatesGraphProjectSlugs } from "../model/connected-projects";
import { buildAgentHandoffSnippet } from "../model/agent-handoff-snippet";
import { splitProjectBrief } from "../model/project-brief";
import { resolveProjectLead } from "../model/project-lead";
import { buildProjectToCheck, isProjectConcept } from "../model/project-to-check";
import { buildProjectChanged } from "../model/project-changed";
import { formatUpdatedDate } from "../model/updated-date";
import { ProjectNowFactsReader, type ProjectNowFacts } from "./now/ProjectNowFactsReader";
import { ProjectActions } from "./ProjectActions";
import type { ProjectMenuItem } from "./ProjectMoreMenu";
import { ProjectHeader } from "./ProjectHeader";
import { ProjectOverviewBody } from "./ProjectOverviewBody";
import { CompositionLegend } from "./composition/CompositionLegend";
import { CompositionEmpty } from "./composition/CompositionEmpty";
import { PageHeaderBar } from "@/shared/ui/layout/page-header-bar";
import { textOfAddress } from "@/shared/lib/navigation/app-address";
import { useOpenWhereWaiting } from "@/features/agent-attention";
import { DESTINATION_ADDRESS } from "@/shared/config/destinations";

const NO_DOMAINS: readonly DomainCompositionRow[] = [];
const NO_IDS: ReadonlySet<string> = new Set();
const NO_STALE_PATHS: ReadonlyMap<string, StaleEvidencePath> = new Map();
/** Connected projects the menu names; the map holds the rest. */
const CONNECTED_IN_MENU = 3;

const SearchPalette = lazy(() => import("@/widgets/search-palette").then((m) => ({ default: m.SearchPalette })));

interface Props {
  slug: string;
  initialProject?: FolderProject | null;
  initialRelated?: Project[];
}

function ProjectDetailShell({
  children,
  projectCount,
  dock = null,
  dockOpen = false,
  fillsHeight = false,
}: {
  children: ReactNode;
  /** Unknown while loading or on a state screen, where the top bar holds no link. */
  projectCount?: number;
  dock?: ReactNode;
  dockOpen?: boolean;
  fillsHeight?: boolean;
}) {
  const t = useTranslations("projectPages.detail");
  const dockCoversPage = useViewportBelow(1280) && dockOpen;
  return (
    <div className="relative flex min-h-full w-full">
      {/* Below `lg` the main reserves the tab bar; from `lg` the frame carries the breath, as `PAGE_FRAME` does. */}
      <main id="main" tabIndex={-1} inert={dockCoversPage} className={cn("topology-ui-scale flex min-w-0 flex-1 flex-col bg-[color:var(--color-canvas)] pb-0")}>
        {/* The page's one h1 is the project's name below, so the bar's title is a label. */}
        <PageHeaderBar frame="page" title={t("topBarProjectsLabel")} titleAs="p" actions={projectCount !== undefined && projectCount > 1 ? <ProjectDetailTopBar /> : undefined} />
        <motion.div
          // A stage brings its own entrance; rising here too would move it twice.
          initial={fillsHeight ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={MOTION.base}
          // A named container: with the dock open the column is narrower than the viewport. The bottom
          // breath equals the composition map's, so a map that fills the window scrolls nothing.
          className={cn("@container/project-page mx-auto w-full max-w-[var(--page-max)] px-[max(1.5rem,env(safe-area-inset-left))] pt-10 pr-[max(2.5rem,env(safe-area-inset-right))] pl-[max(2.5rem,env(safe-area-inset-left))] pb-[max(2.5rem,env(safe-area-inset-bottom))]", fillsHeight && "flex flex-1 flex-col")}
        >
          {children}
        </motion.div>
      </main>
      {dock}
    </div>
  );
}

/**
 * The list is a door only when there is another project to choose: with one project, or while the
 * count is unknown, the bar holds no link (adding a project lives in the page's "More" menu).
 */
function ProjectDetailTopBar() {
  const t = useTranslations("projectPages.detail");
  return (
    <nav aria-label={t("topBarNavLabel")} className="flex min-w-0 items-center">
      <Link
        to="/$locale/projects/"
        data-testid="project-detail-switch"
        className={controlClass({ shape: "chip", size: "md", tone: "secondary" })}
      >
        <LayoutGrid size={ICON_SIZE.sm} aria-hidden />
        {t("topBarSwitch")}
      </Link>
    </nav>
  );
}

function ProjectDetailState({
  title,
  description,
  testId,
}: {
  title: string;
  description: string;
  testId: string;
}) {
  const t = useTranslations("projectPages.detail");
  return (
    <ProjectDetailShell fillsHeight>
      <div className={PAGE_STAGE_FILL}>
        <FeatureStage
          data-testid={testId}
          titleAs="h1"
          art={() => (
            <div className="flex justify-center">
              <BrandPortrait expression="curious" />
            </div>
          )}
          title={<span className="block text-balance">{title}</span>}
          body={description}
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Link to="/$locale/projects/" className={buttonVariants({ variant: "primary", size: "lg" })}>
                {t("stateBackToWorkspace")}
              </Link>
              <Link to="/$locale/topology/" className={buttonVariants({ variant: "outline", size: "lg" })}>
                {t("stateBackToMap")}
              </Link>
            </div>
          }
        />
      </div>
    </ProjectDetailShell>
  );
}

function ProjectDetailLoading() {
  const t = useTranslations("projectPages.detail");
  return (
    <ProjectDetailShell fillsHeight>
      <div className={cn(PAGE_STAGE_FILL, "relative")}>
        <WaitStage mark="reading" delayed data-testid="project-detail-loading" className={PAGE_WAIT_LIFT} title={t("stateLoadingTitle")} />
      </div>
    </ProjectDetailShell>
  );
}

export function ProjectDetailPage({
  slug,
  initialProject = null,
  initialRelated = [],
}: Props) {
  const t = useTranslations("projectPages.detail");
  const failureSentence = useFailureSentence();
  const navigate = useNavigate({ from: '/$locale' });
  const { show: showToast } = useToast();
  const [project, setProject] = useState<FolderProject | null>(
    initialProject,
  );
  const [related, setRelated] = useState<Project[]>(
    initialRelated,
  );
  // One clock per visit, so every "days ago" on the page counts from the same moment.
  const [nowMs] = useState(() => Date.now());
  const buildPromptCopy = useCopyFeedback();

  // Cmd+K opens this page's own palette in place; the shell's search stands aside here.
  const [searchOpen, setSearchOpen] = useState(false);
  useClaimShellKey("search");
  useTypingShortcuts([
    {
      combo: { key: "k", meta: true },
      onFire: () => setSearchOpen((v) => !v),
    },
  ]);
  const handleSearchSelect = useCallback(
    (nextSlug: string) => {
      setSearchOpen(false);
      if (nextSlug === slug) return;
      void navigate(projectDetailAddress(nextSlug));
    },
    [navigate, slug],
  );

  const locale = useLocale();
  const displayName = project ? projectDisplayName(project, locale) : undefined;
  useDocumentTitle(
    Array.from(
      new Set(
        [displayName, t("documentTitleSuffix")].filter(
          (value): value is string => Boolean(value),
        ),
      ),
    ).join(" · ") || null,
  );

  const projectsQuery = useProjects();
  useRecordSelectedProject(project?.slug ?? null);
  const projectMutations = useProjectMutations();
  // Most documents have no `detail:` field, so the body is read from the file itself.
  const { body: vaultBody } = useProjectBody(project?.slug ?? null);
  const bodyContent = project?.detail ?? vaultBody ?? null;
  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    const { next, related: nextRelated } = resolveSubscribeUpdate(
      projectsQuery.projects,
      slug,
    );
    window.queueMicrotask(() => {
      if (cancelled) return;
      if (next) {
        setProject(next);
      } else if (projectsQuery.loaded || projectsQuery.error !== null) {
        // A settled local source is the only truth, even for a slug the static data knows.
        setProject(null);
      }
      setRelated(nextRelated);
    });
    return () => {
      cancelled = true;
    };
  }, [
    projectsQuery.projects,
    projectsQuery.loaded,
    projectsQuery.error,
    slug,
  ]);

  /*
   * An address can outlive its project: another folder's link, a folder switch, a removed document.
   * The page then goes where the Overview door leads in this folder, never to a dead end.
   */
  const projectsDoorAddress = useProjectsDoorAddress() ?? DESTINATION_ADDRESS.projects;
  const projectMissing =
    Boolean(slug) &&
    (projectsQuery.loaded || projectsQuery.error !== null) &&
    !projectsQuery.projects.some((listed) => listed.slug === slug);
  useEffect(() => {
    if (projectMissing) void navigate({ ...projectsDoorAddress, replace: true });
  }, [projectMissing, projectsDoorAddress, navigate]);

  const { insight } = useOntologyInsight();
  const insightNodes = insight?.nodes ?? [];
  const insightEdges = insight?.edges ?? [];
  const localVault = useLocalVaultState("handle");
  const nativeVaultRootPath = localVault.handle ? (getTauriVaultRootPath(localVault.handle) ?? null) : null;
  const agent = useProjectAgent(nativeVaultRootPath);
  useOpenWhereWaiting(agent.route === "agent" && agent.runtime ? nativeVaultRootPath : null, projectDetailAddress(slug), () => agent.setOpen(true));
  const chatWidth = useChatWidth();
  const insightNodeList = insight?.nodes;
  const agentKnownSlugs = useMemo(
    () => new Set((insightNodeList ?? []).map((node) => resolveNodeAgentTarget(node).ref ?? node.id)),
    [insightNodeList],
  );

  const vaultDocs = useVaultDocs();
  const vaultManifest = useVaultManifest();
  const projectSlug = project?.slug ?? null;
  const askHoldings = useCallback(
    async (at: OpenVaultIdentity) =>
      projectHoldings(insightNodeList ?? [], await projectOfOpenVault(at, locale, { slug: projectSlug! })),
    [insightNodeList, locale, projectSlug],
  );
  // One object per answer: a new array identity would lay the whole map out again on every render.
  const holdings = useFolderAnswer(projectSlug === null ? null : `project ${locale} ${projectSlug}`, askHoldings);

  if (!slug) {
    return (
      <ProjectDetailState
        testId="project-detail-invalid"
        title={t("stateInvalidTitle")}
        description={t("stateInvalidDesc")}
      />
    );
  }

  // Still reading the folder, or on the way to where the Overview door leads.
  if (!project) return <ProjectDetailLoading />;

  return (
    <ProjectNowFactsReader nodes={insightNodeList}>
      {(facts) => renderProject(project, facts)}
    </ProjectNowFactsReader>
  );

  // After the guards, so the Git walk and the review reads run only for a found project.
  function renderProject(project: FolderProject, { evidence, recentChanges, review, conceptGaps }: ProjectNowFacts) {
    const projectDoc = noteOfProject(project, vaultDocs);
    const composition = holdings?.composition ?? NO_DOMAINS;
    const domainsOverlap =
      holdings !== null && composition.reduce((sum, row) => sum + row.total, 0) > holdings.capabilities + holdings.elements;
    // Sources and wiki pages are the folder's; nothing ties a file to one project.
    const hasLibrary = (vaultManifest?.sources?.length ?? 0) + countWikiPages(vaultDocs) > 0;
    const projectCapabilities = insightNodes.filter((node) => node.kind === "capability" && isProjectConcept(node, project.slug));
    // Only capabilities the walk could compare count; when none of this project's can be, it has no paths.
    const comparedCapabilities = projectCapabilities.filter((node) => evidence.states.has(node.id)).length;
    const evidenceAvailability =
      evidence.availability === "measured" && comparedCapabilities === 0 ? "no-paths" : evidence.availability;
    const evidenceMeasured = evidenceAvailability === "measured";
    const staleIds = evidenceMeasured
      ? new Set(projectCapabilities.filter((node) => evidence.states.get(node.id) === "stale").map((node) => node.id))
      : NO_IDS;
    const domainNameById = new Map<string, string>();
    for (const domain of composition) {
      domainNameById.set(domain.id, domain.title);
      for (const capability of domain.capabilities) if (!domainNameById.has(capability.id)) domainNameById.set(capability.id, domain.title);
    }
    const toCheck = buildProjectToCheck({
      nodes: insightNodes,
      projectSlug: project.slug,
      reviewRows: review.rows,
      stalePaths: evidenceMeasured ? evidence.stalePaths : NO_STALE_PATHS,
      undefinedSlugs: conceptGaps.definition,
      domainNameById,
      locale,
    });
    const changed = buildProjectChanged(recentChanges.reading ? [] : recentChanges.rows, insightNodes, project.slug, locale);
    const relatesGraphSlugs = findRelatesGraphProjectSlugs(insightNodes, insightEdges, project.slug);
    const connectedProjects = buildConnectedProjects(project, related, relatesGraphSlugs);

    const canManageProject = projectMutations.canEdit;
    /* A sentence in the page's language inside `saveErrorPrefix`; the raw error goes to the console only. */
    const projectSaveErrorMessage = (error: unknown) => {
      if (error instanceof VaultConflictError) return t("saveErrorConflict");
      const failure = failureSentence(error, t("saveErrorGeneric"));
      if (failure.detail) console.error("project save failed", failure.detail);
      return failure.sentence;
    };
    const saveProjectField = async (
      field: "name" | "description",
      next: string,
    ) => {
      if (!project || !canManageProject) return;
      try {
        if (field === "description") await projectMutations.describeProject(project.slug, next);
        else {
          await projectMutations.patchProject(
            project.slug,
            projectHasDisplayName(project, locale) ? { displayName: { locale, value: next } } : { name: next },
          );
        }
        showToast(field === "name" ? t("saveSuccessName") : t("saveSuccessDescription"), "success");
      } catch (error) {
        const message = projectSaveErrorMessage(error);
        showToast(t("saveErrorPrefix", { message }), "error");
        throw error;
      }
    };

    const dedupedBodyContent = stripDuplicateHeading(bodyContent, project.name);
    const description = resolveProjectDescription(
      projectDoc,
      project,
      bodyContent ? resolveProjectLead(dedupedBodyContent ?? bodyContent) : null,
    );
    // The project's own address as text, the form a `returnTo` query carries back here.
    const projectReturnTo = textOfAddress(projectDetailAddress(project.slug));
    const documentAddress = docsVaultAddress({ slug: projectDoc?.slug });
    const briefIsStructured = splitProjectBrief(dedupedBodyContent).sections.length > 0;
    const projectName = displayName ?? project.name;
    const buildPrompt = t("emptyBuildPrompt", { slug: quotedLine(project.slug) });
    const destinations: ProjectMenuItem[] = [
      ...(hasLibrary
        ? [{ label: t("surfaceOpenLibrary"), icon: <Library size={ICON_SIZE.md} aria-hidden />, testId: "project-detail-library-link", address: { to: "/$locale/library/" } as const }]
        : []),
      ...(nativeVaultRootPath !== null
        ? [{ label: t("surfaceOpenHarness"), icon: <Boxes size={ICON_SIZE.md} aria-hidden />, testId: "project-detail-harness-link", address: { to: "/$locale/architecture/" } as const }]
        : []),
      { label: t("surfaceOpenChanges"), icon: <GitCommitHorizontal size={ICON_SIZE.md} aria-hidden />, testId: "project-detail-changes-link", address: { to: "/$locale/changes/" } as const },
      ...connectedProjects.slice(0, CONNECTED_IN_MENU).map((connected) => ({
        label: `${t("connectedTitle")} · ${projectDisplayName(connected, locale)}`,
        icon: <OntologyMapKindGlyph kind="project" size={ICON_SIZE.md} />,
        testId: "project-detail-connected",
        address: projectDetailAddress(connected.slug),
      })),
    ];
    const noDomains = holdings !== null && composition.length === 0;

    return (
      <ProjectDetailShell
        projectCount={projectsQuery.projects.length}
        dockOpen={agent.route === "agent" && Boolean(agent.runtime && nativeVaultRootPath) && agent.open}
        dock={
          agent.route === "agent" && agent.runtime && nativeVaultRootPath ? (
            <ProjectAgentDock
              open={agent.open}
              projectName={projectName}
              projectDoor={projectDetailAddress(project.slug)}
              runtime={agent.runtime}
              runtimes={agent.runtimes}
              onRuntimeChange={agent.setRuntimeId}
              vaultRoot={nativeVaultRootPath}
              mcpServers={agent.mcpServers}
              openingRequest={agent.openingRequest}
              knownSlugs={agentKnownSlugs}
              onClose={() => agent.setOpen(false)}
              chatWidth={chatWidth}
            />
          ) : null
        }
      >
        <ProjectHeader
          name={projectName}
          description={description.text}
          descriptionEditable={canManageProject && description.editable}
          updated={t("heroUpdatedAt", { date: formatUpdatedDate(project.updatedAt, locale, new Date(nowMs)) })}
          editable={canManageProject}
          onSaveName={(next) => saveProjectField("name", next)}
          onSaveDescription={(next) => saveProjectField("description", next)}
          readOnly={canManageProject ? null : <OpenVaultCta testId="project-detail-open-vault" />}
          actions={
            <ProjectActions
              project={project}
              displayName={displayName ?? null}
              canManage={canManageProject}
              fullEditAddress={projectEditAddress(project.slug, { returnTo: projectReturnTo })}
              projectReturnTo={projectReturnTo}
              documentAddress={documentAddress}
              filePath={`${project.noteSlug}.md`}
              handoffSnippet={buildAgentHandoffSnippet(project.slug)}
              brief={{
                prompt: t("briefPrompt", { slug: quotedLine(project.slug), argument: JSON.stringify(project.slug), doc: quotedLine(projectDoc?.path ?? `${project.slug}.md`) }),
                explanation:
                  agent.route === "agent"
                    ? t("briefAskAgent")
                    : briefIsStructured
                      ? t("briefAskStructured")
                      : t("briefAskUnstructured"),
                startAgent: agent.route === "agent" ? agent.start : null,
              }}
              destinations={destinations}
            />
          }
        />

        <CompositionLegend
          counts={holdings}
          overlapNote={domainsOverlap ? t("domainOverlapNote") : null}
          stale={evidenceMeasured ? "shown" : evidenceAvailability === "reading" ? "reading" : "absent"}
          showMarks={!noDomains}
        />

        {holdings === null ? (
          <div data-testid="project-detail-composition-pending" aria-busy="true" className="mt-4 min-h-[340px]" />
        ) : noDomains ? (
          <div className="mt-4">
            <CompositionEmpty
              actions={
                <>
                  {agent.route === "agent" ? (
                    <Button type="button" variant="primary" size="sm" data-testid="project-detail-empty-ask-agent" onClick={() => agent.start(buildPrompt, "build")}>
                      {t("emptyAskAgent")}
                    </Button>
                  ) : (
                    <Button type="button" variant="primary" size="sm" data-testid="project-detail-empty-copy-prompt" onClick={() => void buildPromptCopy.copy(buildPrompt)}>
                      {buildPromptCopy.state === "copied" ? t("emptyCopied") : t("emptyCopyPrompt")}
                    </Button>
                  )}
                  <Link
                    to="/$locale/topology/"
                    search={{ workbench: "create" }}
                    data-testid="project-detail-composition-empty-action"
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    {t("domainEmptyAction")}
                  </Link>
                </>
              }
            />
          </div>
        ) : (
          <ProjectOverviewBody
            domains={composition}
            relations={buildDomainRelations(insightNodes, insightEdges, composition)}
            marks={{ staleIds, changedIds: changed.changedIds }}
            toCheck={toCheck}
            availability={evidenceAvailability}
            toCheckBusy={review.reading || evidenceAvailability === "reading"}
            changed={changed}
            windowDays={recentChanges.windowDays}
            changedReading={recentChanges.reading}
            docs={vaultDocs}
            nowMs={nowMs}
          />
        )}

        <SilentSuspense>
          <SearchPalette
            open={searchOpen}
            onClose={() => setSearchOpen(false)}
            projects={related}
            onSelect={handleSearchSelect}
            containerLabel={null}
          />
        </SilentSuspense>
      </ProjectDetailShell>
    );
  }
}
