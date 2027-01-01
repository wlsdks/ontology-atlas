import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from '@/shared/ui/routing/link';
import { useNavigate } from '@tanstack/react-router';
import { motion } from "framer-motion";
import { LayoutGrid } from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from "@/shared/ui/tokens/page-frame";
import { BrandPortrait } from "@/shared/ui/marks/moru/brand-portrait";
import { useLocale, useTranslations } from "use-intl";
import { OpenVaultCta } from "@/features/docs-vault-local";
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
import { useSaysGone } from "@/shared/ui/fields/gone-file";
import { documentNotice } from "@/shared/ui/toast/document-notice";
import { useKeptWhileEdited } from "@/shared/lib/navigation/use-kept-while-edited";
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
} from "@/features/project-data-source";
import { docsVaultAddress, openedFromProject, noteOfProject, type FolderProject } from "@/entities/docs-vault";
import { VaultConflictError, useLocalVaultState, useVaultSessionIdentityScope } from "@/entities/vault-session";
import { isProjectConcept, projectChangedAtMs, resolveNodeAgentTarget } from "@/entities/knowledge-graph";
import type { OpenVaultIdentity } from "@/shared/lib/open-vault/open-vault-protocol";
import { projectOfOpenVault } from "@/shared/lib/open-vault/tauri-open-vault-tree-facts";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import type { TalkTurnActivity } from "@/features/agent-talk";
import { ConversationDoor, useChatWidth, useLendsItsDock } from "@/widgets/agent-talk-panel";
import { useProjectAgent } from "../lib/use-project-agent";
import { ProjectAgentDock } from "./ProjectAgentDock";
import { useFolderAnswer, useOntologyInsight, type StaleEvidencePath } from "@/features/vault-ontology";
import { changedWords } from "@/shared/lib/locale-text/changed-words";
import { useDocumentTitle } from "@/shared/lib/public-pages/use-document-title";
import { useViewportBelow } from "@/shared/lib/use-viewport-below";
import { useFailureSentence } from "@/shared/lib/failures/use-failure-sentence";
import { resolveSubscribeUpdate } from "../model/resolve-subscribe-update";
import { resolveProjectDescription } from "../model/project-description";
import { stripDuplicateHeading } from "@/shared/lib/vault-document/strip-duplicate-heading";
import { projectHoldings, type DomainCompositionRow, type ProjectHoldings } from "../model/domain-composition";
import { buildDomainRelations } from "../model/domain-relations";
import { buildConnectedProjects, findRelatesGraphProjectSlugs } from "../model/connected-projects";
import { buildAgentHandoffSnippet } from "../model/agent-handoff-snippet";
import { splitProjectBrief } from "../model/project-brief";
import { resolveProjectLead } from "../model/project-lead";
import { buildProjectToCheck } from "../model/project-to-check";
import { buildProjectChanged } from "../model/project-changed";
import { useAgeWords } from "./now/now-parts";
import { ProjectNowFactsReader, type ProjectNowFacts } from "./now/ProjectNowFactsReader";
import { ProjectActions } from "./ProjectActions";
import type { ProjectMenuItem } from "./ProjectMoreMenu";
import { ProjectHeader } from "./ProjectHeader";
import { ProjectOverviewBody } from "./ProjectOverviewBody";
import { CompositionLegend, UnheldConcepts } from "./composition/CompositionLegend";
import { CompositionEmpty } from "./composition/CompositionEmpty";
import { PageHeaderBar } from "@/shared/ui/layout/page-header-bar";
import { textOfAddress } from "@/shared/lib/navigation/app-address";
import { useOpenWhereWaiting } from "@/shared/lib/agent-chat/open-where-waiting";
import { DESTINATION_ADDRESS } from "@/shared/config/destinations";

const NO_CONCEPTS: ProjectHoldings["unheld"] = [];
const NO_DOMAINS: readonly DomainCompositionRow[] = [];
const NO_STALE_PATHS: ReadonlyMap<string, StaleEvidencePath> = new Map();
/** Connected projects the menu names; the map holds the rest. */
const CONNECTED_IN_MENU = 3;


interface Props {
  slug: string;
  initialProject?: FolderProject | null;
  initialRelated?: Project[];
}

function ProjectDetailShell({
  children,
  projectCount,
  door = null,
  dock = null,
  dockOpen = false,
  fillsHeight = false,
}: {
  children: ReactNode;
  /** Unknown while loading or on a state screen, where the top bar holds no link. */
  projectCount?: number;
  /** The button of the conversation docked beside the page. */
  door?: ReactNode;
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
        <PageHeaderBar title={t("topBarProjectsLabel")} titleAs="p" actions={projectCount !== undefined && projectCount > 1 ? <ProjectDetailTopBar /> : undefined} door={door} />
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
  const ageOf = useAgeWords();
  const failureSentence = useFailureSentence();
  const navigate = useNavigate({ from: '/$locale' });
  const { show: showToast } = useToast();
  // One clock per visit, so every "days ago" on the page counts from the same moment.
  const [nowMs] = useState(() => Date.now());
  const buildPromptCopy = useCopyFeedback();

  const projectsQuery = useProjects();
  /* Read from the folder's projects as they render: a settled local source is the only truth, even
     for a slug the static data knows; until it settles, the page shows what it was given. */
  const resolved = useMemo(
    () => (slug ? resolveSubscribeUpdate(projectsQuery.projects, slug) : null),
    [projectsQuery.projects, slug],
  );
  const sourceSettled = projectsQuery.loaded || projectsQuery.error !== null;
  const inFolder: FolderProject | null = resolved ? (resolved.next ?? (sourceSettled ? null : initialProject)) : initialProject;
  const [holdsInPlace, setHoldsInPlace] = useState(false);
  const vaultDocs = useVaultDocs();
  const read = useMemo(() => inFolder && { project: inFolder, note: noteOfProject(inFolder, vaultDocs) }, [inFolder, vaultDocs]);
  const { shown, isGone } = useKeptWhileEdited(read, slug, holdsInPlace);
  const project = shown?.project ?? null;
  const projectDoc = shown?.note;
  const saysGone = useSaysGone(isGone);
  const related: Project[] = resolved ? resolved.related : initialRelated;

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

  useRecordSelectedProject(project?.slug ?? null);
  const projectMutations = useProjectMutations();
  // Most documents have no `detail:` field, so the body is read from the file itself.
  const { body: vaultBody } = useProjectBody(project?.slug ?? null);
  const bodyContent = project?.detail ?? vaultBody ?? null;

  /*
   * An address can outlive its project: another folder's link or a folder switch. The page then goes where
   * the Overview door leads in this folder, never to a dead end. A project that leaves while it is open is
   * named and the list follows it: the door leads to another project, which would stand there as if it were this one.
   */
  const projectsDoorAddress = useProjectsDoorAddress() ?? DESTINATION_ADDRESS.projects;
  const projectMissing =
    Boolean(slug) &&
    (projectsQuery.loaded || projectsQuery.error !== null) &&
    !projectsQuery.projects.some((listed) => listed.slug === slug);
  const folder = useVaultSessionIdentityScope();
  const openProject = useRef<{ folder: string; slug: string; name: string; note: string; isSaid: boolean } | null>(null);
  const listed = resolved?.next ?? null;
  useEffect(() => {
    if (listed) openProject.current = { folder, slug, name: projectDisplayName(listed, locale), note: listed.noteSlug, isSaid: false };
  }, [folder, listed, locale, slug]);
  useEffect(() => {
    if (!projectMissing || isGone) return;
    const left = openProject.current?.slug === slug && openProject.current.folder === folder ? openProject.current : null;
    if (left && !left.isSaid) {
      openProject.current = { ...left, isSaid: true };
      showToast(t("leftFolder", { name: left.name }), "info", undefined, { offer: documentNotice(left.note) });
    }
    void navigate({ ...(left ? DESTINATION_ADDRESS.projects : projectsDoorAddress), replace: true });
  }, [projectMissing, isGone, folder, slug, projectsDoorAddress, navigate, showToast, t]);

  const { insight } = useOntologyInsight();
  const insightNodes = insight?.nodes ?? [];
  const insightEdges = insight?.edges ?? [];
  const localVault = useLocalVaultState("handle");
  const nativeVaultRootPath = localVault.handle ? (getTauriVaultRootPath(localVault.handle) ?? null) : null;
  const agent = useProjectAgent(nativeVaultRootPath);
  useLendsItsDock(agent.route === "unavailable");
  const [turnActivity, setTurnActivity] = useState<TalkTurnActivity | null>(null);
  useOpenWhereWaiting(agent.route === "agent" && agent.runtime ? nativeVaultRootPath : null, projectDetailAddress(slug), () => agent.setOpen(true), agent.open);
  const chatWidth = useChatWidth();
  const insightNodeList = insight?.nodes;
  const agentKnownSlugs = useMemo(
    () => new Set((insightNodeList ?? []).map((node) => resolveNodeAgentTarget(node).ref ?? node.id)),
    [insightNodeList],
  );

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
  function renderProject(project: FolderProject, { evidence, recentChanges, review, conceptGaps, docDates }: ProjectNowFacts) {
    const composition = holdings?.composition ?? NO_DOMAINS;
    const domainsOverlap =
      holdings !== null && composition.reduce((sum, row) => sum + row.total, 0) > holdings.capabilities + holdings.elements;
    // When none of this project's concepts could be compared nor left untold, the project has no paths.
    const compared = insightNodes.some((node) => (evidence.states.has(node.id) || evidence.untold.has(node.id)) && isProjectConcept(node, project.slug));
    const evidenceAvailability = evidence.availability === "measured" && !compared ? "no-paths" : evidence.availability;
    const evidenceMeasured = evidenceAvailability === "measured";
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
      untold: evidence.untold,
      undefinedSlugs: conceptGaps.definition,
      domainNameById,
      locale,
    });
    const changed = buildProjectChanged(recentChanges.reading ? [] : recentChanges.rows, insightNodes, project.slug, locale, nowMs);
    const changedAtMs = docDates.reading ? null : projectChangedAtMs(project, insightNodes, docDates.index);
    const updated = changedAtMs === null ? null : changedWords(changedAtMs, locale, nowMs, ageOf);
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
    const documentAddress = docsVaultAddress({ slug: projectDoc?.slug, via: openedFromProject(project.slug) });
    const briefIsStructured = splitProjectBrief(dedupedBodyContent).sections.length > 0;
    const projectName = displayName ?? project.name;
    const buildPrompt = t("emptyBuildPrompt", { slug: quotedLine(project.slug) });
    // Only other projects: the rail beside the page already leads to every other screen.
    const connectedItems: ProjectMenuItem[] = connectedProjects.slice(0, CONNECTED_IN_MENU).map((connected) => ({
      label: `${t("connectedTitle")} · ${projectDisplayName(connected, locale)}`,
      icon: <OntologyMapKindGlyph kind="project" size={ICON_SIZE.md} />,
      testId: "project-detail-connected",
      address: projectDetailAddress(connected.slug),
    }));
    const noDomains = holdings !== null && composition.length === 0;

    return (
      <ProjectDetailShell
        projectCount={projectsQuery.projects.length}
        door={
          agent.route === "agent" && agent.runtime && nativeVaultRootPath ? (
            <ConversationDoor
              testId="project-open-conversation"
              agentLabel={agent.runtime.label}
              doing={turnActivity?.state ?? null}
              open={agent.open}
              onToggle={() => agent.setOpen(!agent.open)}
            />
          ) : null
        }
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
              onTurnActivityChange={setTurnActivity}
              chatWidth={chatWidth}
            />
          ) : null
        }
      >
        <ProjectHeader
          name={projectName}
          description={description.text}
          descriptionEditable={canManageProject && description.editable}
          editable={canManageProject}
          onSaveName={(next) => saveProjectField("name", next)}
          onSaveDescription={(next) => saveProjectField("description", next)}
          isGone={saysGone}
          onHoldsWords={setHoldsInPlace}
          readOnly={canManageProject ? null : <OpenVaultCta testId="project-detail-open-vault" />}
          actions={
            <ProjectActions
              project={project}
              displayName={displayName ?? null}
              canManage={canManageProject}
              isGone={saysGone}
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
              connected={connectedItems}
            />
          }
        />

        <CompositionLegend
          counts={holdings}
          updated={updated && t("heroUpdatedAt", { date: updated })}
          overlapNote={domainsOverlap ? t("domainOverlapNote") : null}
          toReview={toCheck.reviewIds.size > 0 || (evidenceMeasured && toCheck.untold === 0) ? "shown" : evidenceAvailability === "reading" ? "reading" : "absent"}
          reviewCount={toCheck.reviewIds.size}
          showMarks={!noDomains}
        />
        <UnheldConcepts concepts={holdings?.unheld ?? NO_CONCEPTS} />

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
                    search={{ p: `project:${project.slug}`, workbench: "create" }}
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
            marks={{ reviewIds: toCheck.reviewIds, changedIds: changed.changedIds }}
            toCheck={toCheck}
            availability={evidenceAvailability}
            toCheckBusy={review.reading || evidenceAvailability === "reading"}
            changed={changed}
            windowDays={recentChanges.windowDays}
            changedReading={recentChanges.reading}
            docs={vaultDocs}
            projectSlug={project.slug}
            nowMs={nowMs}
          />
        )}
      </ProjectDetailShell>
    );
  }
}
