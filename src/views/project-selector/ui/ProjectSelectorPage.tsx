import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useLocale, useTranslations } from "use-intl";
import { noteOfProject, type FolderProject } from "@/entities/docs-vault";
import { MOTION, OVERLAY_RISE, OVERLAY_RISE_REDUCED, OVERLAY_SETTLED } from "@/shared/motion";
import { framerSpring, SPRING } from "@/shared/motion/spring";
import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { projectDetailAddress, topologyProjectNodeAddress, projectDisplayName, type Project } from "@/entities/project";
import { OpenVaultCta } from "@/features/docs-vault-local";
import { useDataSourceMode, useLocalVaultState, useVaultIdentityScope } from "@/entities/vault-session";
import { useHydrated } from "@/shared/lib/render-timing/use-hydrated";
import { RouteLoadingFallback } from "@/shared/ui/fallbacks/route-loading-fallback";
import { Link } from '@/shared/ui/routing/link';
import { Copy, Plus } from "lucide-react";
import { useDocumentTitle } from "@/shared/lib/public-pages/use-document-title";
import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";
import { Button, buttonVariants, FeatureStage, OntologyMapKindGlyph } from "@/shared/ui";
import { badgeClass } from "@/shared/ui/badge-class";
import { usePanelPresence } from "@/shared/lib/render-timing/use-presence";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { controlClass } from "@/shared/ui/control-class";
import { PAGE_FRAME, PAGE_LEDE, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from "@/shared/ui/tokens/page-frame";
import { PageHeaderBar } from "@/shared/ui/layout/page-header-bar";
import { WaitStage } from "@/shared/ui/status/wait-stage";
import { cn } from "@/shared/lib/cn";
import { AppSettingsMenu } from "@/widgets/app-settings-menu";
import { useNavRailSettingsSlot } from "@/widgets/app-nav-rail";
import { resolveAuthoredDescription } from "../lib/authored-description";
import { resolveRiseBaseline, slugsToRise, type ShownProjects } from "../lib/rise-rule";
import { useProjects, useSelectedProjectSlug, useVaultDocs } from "@/features/project-data-source";
import { useOntologyInsight, useVaultDocDates } from "@/features/vault-ontology";
import { projectChangedAtMs } from "@/entities/knowledge-graph";
import { changedWords } from "@/shared/lib/locale-text/changed-words";
import { ProjectCardArtwork } from "./ProjectCardArtwork";
import type { AppAddress } from "@/shared/lib/navigation/app-address";

type SelectorTranslator = ReturnType<typeof useTranslations<"projectPages.selector">>;

const ageWords = (t: SelectorTranslator) => (days: number) =>
  days === 0 ? t("activityAgoToday") : days === 1 ? t("activityAgoYesterday") : t("activityAgoDaysAgo", { days });

let lastShown: ShownProjects | null = null;

const TILE_SPRING = framerSpring(SPRING.surface);
const NEW_PROJECT_ADDRESS: AppAddress = { to: "/$locale/project/new/", search: { returnTo: "/projects/" } };

const TILE_SURFACE =
  "rounded-card border bg-[color:var(--color-panel)] shadow-[inset_0_1px_0_var(--color-overlay-1)]";

/** The exported page holds the neutral frame: the remembered folder is known after hydration. */
export function ProjectSelectorPage() {
  const hydrated = useHydrated();
  return hydrated ? <ProjectSelectorContent /> : <RouteLoadingFallback />;
}

function ProjectSelectorContent() {
  const t = useTranslations("projectPages.selector");
  useDocumentTitle(t("documentTitle"));
  const { projects, loaded } = useProjects();
  const dataSourceMode = useDataSourceMode();
  // Without a folder there is no selection.
  const selection = useSelectedProjectSlug();
  const selectedSlug = dataSourceMode === "no-folder" ? null : selection;
  const orderedProjects = useMemo(() => selectedFirst(projects, selectedSlug), [projects, selectedSlug]);
  const docs = useVaultDocs();
  const dates = useVaultDocDates();
  const { insight } = useOntologyInsight();
  const changedAt = useMemo(
    () => new Map(dates.reading ? [] : projects.map((project) => [project.slug, projectChangedAtMs(project, insight?.nodes ?? [], dates.index)])),
    [dates, insight, projects],
  );
  const vault = useLocalVaultState("example", "handle", "status");
  const tSwitch = useTranslations("vaultSwitch");
  const navRailSettingsSlot = useMemo(
    () => <AppSettingsMenu mode={dataSourceMode} triggerVariant="rail-tile" />,
    [dataSourceMode],
  );
  useNavRailSettingsSlot(navRailSettingsSlot);
  const reducedMotion = usePrefersReducedMotion();
  const loading = dataSourceMode === "local" && (vault.status === "opening" || vault.status === "loading");
  const empty = projects.length === 0;
  const stage = usePanelPresence(empty && !loading);
  // Only the stage for no project yet is centred on the slot; any project, even the one, is a list under the bar.
  const placedOnStage = stage.mounted;
  const openingName = vault.handle?.name;
  const ready = loaded && dataSourceMode === "local";
  const scope = useVaultIdentityScope();
  const [baseline, setBaseline] = useState<ShownProjects | null>(null);
  const setKey = projects.map((project) => project.slug).join("\n");
  if (ready && (baseline === null || baseline.scope !== scope)) {
    setBaseline({ scope, slugs: resolveRiseBaseline(lastShown, scope, setKey.split("\n")) });
  }
  useEffect(() => {
    if (ready) lastShown = { scope, slugs: new Set(setKey.split("\n")) };
  }, [ready, scope, setKey]);
  const rising = new Set(baseline ? slugsToRise(baseline.slugs, setKey.split("\n")) : []);
  const riseStart = reducedMotion ? OVERLAY_RISE_REDUCED : OVERLAY_RISE;
  const riseTransition = reducedMotion ? MOTION.fast : MOTION.base;

  return (
    <div className="flex min-h-full w-full">
      <main
        id="main"
        tabIndex={-1}
        className={cn(
          "flex min-w-0 flex-1 flex-col bg-[color:var(--color-canvas)]",
        )}
      >
        <PageHeaderBar
          title={t("headerTitle")}
          meta={
            loading ? null : (
              <span
                data-testid="project-selector-count"
                className="text-label tracking-[var(--tracking-caps-08)] text-[color:var(--color-text-tertiary)]"
              >
                {t("projectCount", { count: projects.length })}
              </span>
            )
          }
          actions={
            <>
              {dataSourceMode === "no-folder" ? <OpenVaultCta testId="project-selector-open-vault" /> : null}
              <div className="hidden">
                <AppSettingsMenu mode={dataSourceMode} triggerVariant="chrome-tile" />
              </div>
            </>
          }
        />
        <div className={cn(PAGE_FRAME, "relative", placedOnStage || loading ? PAGE_STAGE_FILL : "md:pt-10 pb-10")}>
          {loading ? (
            <WaitStage
              mark="reading"
              delayed
              data-testid="project-selector-loading"
              className={PAGE_WAIT_LIFT}
              title={openingName ? tSwitch("openingNamed", { name: openingName }) : tSwitch("openingUnnamed")}
            />
          ) : (
          <>
          {stage.mounted ? (
            <div
              data-placement={empty ? "stage" : undefined}
              inert={stage.exiting}
              aria-hidden={stage.exiting || undefined}
              className={cn(
                "flex min-w-0 flex-1 flex-col",
                stage.exiting && cn("motion-swap-out pointer-events-none absolute inset-x-0 top-0 min-h-full px-10", PAGE_STAGE_FILL),
              )}
            >
              <FirstProjectStage t={t} />
            </div>
          ) : null}
          {empty ? null : (
          <motion.div
            data-placement="list"
            className="min-w-0"
            initial={stage.exiting ? { opacity: 0 } : false}
            animate={{ opacity: 1 }}
            layout={reducedMotion ? false : "position"}
            layoutDependency={placedOnStage}
            transition={{ default: TILE_SPRING, opacity: riseTransition }}
          >
          <p className={`mt-2 max-w-[calc(var(--measure-doc-column)-2*var(--measure-doc-gutter))] ${PAGE_LEDE}`}>
            {projects.length === 1 ? t("ledeSole") : t("lede")}
          </p>

            <ul
              data-testid="project-selector-grid"
              className={cn("mt-7 grid list-none gap-[var(--card-gap)] p-0 grid-cols-2")}
            >
              {orderedProjects.map((project) => {
                const doc = noteOfProject(project, docs);
                return (
                  <motion.li
                    key={project.slug}
                    className="flex min-w-0"
                    initial={rising.has(project.slug) ? riseStart : false}
                    animate={OVERLAY_SETTLED}
                    transition={riseTransition}
                  >
                    <ProjectCard
                      project={project}
                      changedAtMs={changedAt.get(project.slug) ?? null}
                      description={resolveAuthoredDescription(doc, project)}
                      selected={project.slug === selectedSlug}
                      t={t}
                    />
                  </motion.li>
                );
              })}
            </ul>
            <motion.div layout={reducedMotion ? false : "position"} layoutDependency={setKey} transition={TILE_SPRING}>
              {/* The read-only example takes no new project. */}
              {vault.example ? null : <NextProjectSection t={t} />}
            </motion.div>
          </motion.div>
          )}
          </>
          )}
        </div>
      </main>
    </div>
  );
}

function selectedFirst(projects: FolderProject[], selectedSlug: string | null): FolderProject[] {
  const selected = projects.find((project) => project.slug === selectedSlug);
  return selected ? [selected, ...projects.filter((project) => project !== selected)] : projects;
}

function ProjectCard({
  project,
  changedAtMs,
  description,
  selected,
  t,
}: {
  project: Project;
  /** As the project's own page dates it (`projectChangedAtMs`); null while Git is asked. */
  changedAtMs: number | null;
  description: string | null;
  selected: boolean;
  t: SelectorTranslator;
}) {
  const locale = useLocale();
  const name = projectDisplayName(project, locale);
  const detailAddress = projectDetailAddress(project.slug);
  const [nowMs] = useState(() => Date.now());
  const updated = changedAtMs === null ? null : changedWords(changedAtMs, locale, nowMs, ageWords(t));

  return (
    /* The name's link stretches over the card; the footer doors stand above it on `z-[1]`. */
    <article
      data-testid="project-selector-card"
      data-selected={selected || undefined}
      className={cn(
        TILE_SURFACE,
        "group relative flex w-full min-w-0 flex-col transition-[background-color,border-color] duration-[var(--motion-fast)] ease-[var(--motion-ease)] hover:border-[color:var(--color-border-strong)] hover:bg-[color:var(--color-overlay-2)] focus-within:border-[color:var(--color-border-strong)]",
        selected ? "border-[color:var(--color-border-strong)]" : "border-[color:var(--color-border-soft)]",
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col p-[var(--card-pad)]">
        <div className="flex min-w-0 items-center gap-2.5">
          <OntologyMapKindGlyph kind="project" className="shrink-0" />
          <h2 className="min-w-0 truncate text-title font-[var(--font-weight-strong)] tracking-[var(--tracking-card)]">
            <Link
              {...detailAddress}
             
              aria-current={selected ? "true" : undefined}
              className={controlClass({
                shape: "link",
                tone: "secondary",
                hoverInk: "strong",
                className:
                  "min-w-0 max-w-full text-title text-[color:var(--color-text-primary)] after:absolute after:inset-0 after:rounded-card after:content-[''] focus-visible:ring-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-[color:var(--color-indigo-focus-ring)]",
              })}
            >
              <span className="min-w-0 truncate">{name}</span>
            </Link>
          </h2>
          {selected ? (
            <span
              data-testid="project-selector-selected-tag"
              className={badgeClass({
                shape: "tag",
                className: "shrink-0 border border-[color:var(--color-border-soft)] py-0.5 text-[color:var(--color-text-secondary)]",
              })}
            >
              {t("selectedTag")}
            </span>
          ) : null}
        </div>
        {/* No reserved lines: the row stretches cards and pins footers. The clamp is a last resort. */}
        <p className="mt-2.5 line-clamp-4 max-w-[var(--measure-prose)] text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
          {description ?? (
            <span className="text-[color:var(--color-text-tertiary)]">{t("cardDescriptionFallback")}</span>
          )}
        </p>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 border-t border-[color:var(--color-divider)] px-[var(--card-pad)] py-3">
        <span data-testid="project-selector-updated" className="mr-auto text-label text-[color:var(--color-text-tertiary)]">
          {updated === null ? null : <>{t("cardUpdatedPrefix")} {updated}</>}
        </span>
        <Link
          {...topologyProjectNodeAddress(project.slug)}
         
          className={controlClass({ shape: "chip", size: "md", tone: "secondary", className: "relative z-[1]" })}
        >
          {t("footTopologyView")}
        </Link>
        <Link
          {...detailAddress}
         
          aria-label={t("cardDetailAriaLabel", { name })}
          className={controlClass({ shape: "chip", size: "md", tone: "secondary", className: "relative z-[1]" })}
        >
          {t("footDetail")}
        </Link>
      </div>
    </article>
  );
}


/** One line under the cards: the form is the action, the agent request its quiet alternative. */
function NextProjectSection({ t }: { t: SelectorTranslator }) {
  const copy = useCopyFeedback();
  const copyLabel = copyLabelFor(copy.state, t);
  return (
    <section
      data-testid="project-selector-next-slot"
      aria-label={t("nextSlotTitle")}
      className="mt-8 flex min-w-0 flex-wrap items-center gap-x-5 gap-y-3 border-t border-[color:var(--color-divider)] pt-5"
    >
      <Link
        {...NEW_PROJECT_ADDRESS}
        data-testid="project-selector-new-cta"
        className={buttonVariants({ variant: "outline", size: "sm" })}
      >
        <Plus size={ICON_SIZE.sm} aria-hidden />
        {t("ctaNewProject")}
      </Link>
      <button
        type="button"
        data-testid="project-selector-next-copy"
        onClick={() => void copy.copy(t("nextSlotPrompt"))}
        className={controlClass({ shape: "link", size: "md", hoverInk: "strong", className: "touch-hit-expand max-w-full" })}
      >
        <Copy size={ICON_SIZE.sm} aria-hidden />
        <span aria-live="polite" className="min-w-0 truncate">{copyLabel}</span>
      </button>
    </section>
  );
}

function copyLabelFor(state: ReturnType<typeof useCopyFeedback>["state"], t: SelectorTranslator) {
  return state === "copied" ? t("nextSlotCopied") : state === "failed" ? t("nextSlotCopyError") : t("nextSlotCopy");
}

function withInlineCode(sentence: string) {
  return sentence.split("`").map((part, index) => (index % 2 === 1 ? (
    <code key={index} className="whitespace-nowrap rounded-micro bg-[color:var(--color-overlay-2)] px-1 font-mono text-[color:var(--color-text-primary)]">{part}</code>
  ) : part));
}

function FirstProjectStage({ t }: { t: SelectorTranslator }) {
  const copy = useCopyFeedback();
  const copyLabel = copyLabelFor(copy.state, t);
  return (
    <FeatureStage
      data-testid="project-selector-first-stage"
      artWidth="wide"
      art={(state) => <ProjectCardArtwork {...state} />}
      title={t("stageTitle")}
      body={t("stageBody")}
      action={
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link
            {...NEW_PROJECT_ADDRESS}
            data-testid="project-selector-new-cta"
            className={buttonVariants({ variant: "primary", size: "lg" })}
          >
            <Plus size={ICON_SIZE.lg} aria-hidden />
            {t("ctaNewProject")}
          </Link>
          <Button
            size="lg"
            variant="ghost"
            data-testid="project-selector-next-copy"
            onClick={() => void copy.copy(t("nextSlotPrompt"))}
            className="max-w-full"
          >
            <Copy size={ICON_SIZE.lg} aria-hidden />
            <span aria-live="polite" className="min-w-0 truncate">{copyLabel}</span>
          </Button>
        </div>
      }
      note={<p className="text-pretty">{withInlineCode(t("emptyStateDesc"))}</p>}
    />
  );
}
