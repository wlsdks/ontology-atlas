import { useMemo } from "react";
import { useTranslations } from "use-intl";

import {
  ProjectCard,
  computeHubSlugs,
  isSharedNode,
  resolveProjectCompletenessInsight,
  resolveProjectFreshnessInsight,
  type Project,
} from "@/entities/project";
import { useTaxonomy } from "@/features/taxonomy";
import {
  createCompleteness,
  previewProjectFromValues,
} from "../model/form-values";
import type { ProjectFormValues } from "../model/schema";

export function ProjectFormPreview({
  mode,
  values,
  initialProject,
  isDirty,
  saveNotice,
  allProjects,
}: {
  mode: "create" | "edit";
  values: ProjectFormValues;
  initialProject?: Project;
  isDirty: boolean;
  saveNotice: string | null;
  allProjects: Project[];
}) {
  const t = useTranslations("settings.projectForm");
  const tFreshness = useTranslations("projectFreshness");
  const { getCategory, getStatus } = useTaxonomy();
  const previewProject = useMemo<Project>(
    () => previewProjectFromValues(values, initialProject),
    [values, initialProject],
  );
  const completenessInsight = useMemo(
    () =>
      mode !== "create"
        ? resolveProjectCompletenessInsight(previewProject)
        : createCompleteness(previewProject),
    [mode, previewProject],
  );
  const freshnessInsight = useMemo(
    () => resolveProjectFreshnessInsight(previewProject),
    [previewProject],
  );
  return (
    <aside className="order-none">
      <div className="sticky top-[calc(var(--app-title-bar-height)+0.5rem)]">
        {(mode === "edit" || saveNotice) && (
          <div className="mb-4 rounded-panel border border-[color:var(--color-overlay-2)] bg-[color:var(--color-panel)] p-[var(--card-pad)]">
            <p className="font-mono text-caption uppercase tracking-[var(--tracking-caps-12)] text-[color:var(--color-text-quaternary)]">
              {t("preview.previewEyebrow")}
            </p>
            {saveNotice ? (
              <div
                role="status"
                className="mt-3 rounded-card border border-[color:var(--color-indigo-a28)] bg-[color:var(--color-indigo-a10)] px-4 py-3 text-body-lg text-[color:var(--color-indigo-text-soft)]"
              >
                {saveNotice}
              </div>
            ) : null}
            {mode === "edit" ? (
              <>
                <p className="mt-3 text-body-lg text-[color:var(--color-text-secondary)]">
                  {t("preview.liveHint")}
                </p>
                {!saveNotice && !isDirty ? (
                  <p className="mt-2 text-body-lg text-[color:var(--color-text-secondary)]">
                    {t("preview.noChanges")}
                  </p>
                ) : null}
              </>
            ) : null}
          </div>
        )}
        <p className="mb-3 font-mono text-caption uppercase tracking-[var(--tracking-caps-12)] text-[color:var(--color-text-quaternary)]">
          {t("preview.cardEyebrow")}
        </p>
        {/* No frame around the card: the preview matches the map, which has none. */}
        <div className="flex items-start justify-center rounded-panel bg-[color:var(--color-canvas)] py-4">
          <ProjectCard
            project={previewProject}
            category={(() => {
              const c = getCategory(previewProject.category);
              return c
                ? {
                    borderStyle: c.borderStyle,
                    sideLabelText: c.sideLabelText ?? c.labelEn ?? c.label,
                  }
                : undefined;
            })()}
            statusDotColor={
              getStatus(previewProject.status)?.dotColor ?? "neutral"
            }
            shared={
              !previewProject.isHub &&
              isSharedNode(
                previewProject.dependencies,
                computeHubSlugs(allProjects),
              )
            }
            hubEyebrow={t("preview.cardHubEyebrow")}
            sharedEyebrow={t("preview.cardSharedEyebrow")}
            descriptionEmptyLabel={t("preview.cardDescriptionEmpty")}
            preview
          />
        </div>
        <p className="mt-2 text-label text-[color:var(--color-text-quaternary)]">
          {t("preview.cardCaption")}
        </p>
        <div className="mt-4 rounded-panel border border-[color:var(--color-overlay-2)] bg-[color:var(--color-panel)] p-[var(--card-pad)]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-mono text-caption uppercase tracking-[var(--tracking-caps-12)] text-[color:var(--color-text-quaternary)]">
                {t("preview.completenessLabel")}
              </p>
              <p className="mt-2 text-title font-[var(--font-weight-signature)] tabular-nums text-[color:var(--color-text-primary)]">
                {completenessInsight.score}%
              </p>
            </div>
            <div className="text-right">
              <p className="font-mono text-caption uppercase tracking-[var(--tracking-caps-12)] text-[color:var(--color-text-quaternary)]">
                {t("preview.publicStatusLabel")}
              </p>
              <p className="mt-2 text-body-lg text-[color:var(--color-text-secondary)]">
                {isDirty ? t("preview.publicStatusDirty") : tFreshness(freshnessInsight.level)}
              </p>
            </div>
          </div>
          <p className="mt-2 text-label text-[color:var(--color-text-quaternary)]">
            {t(mode === "create" ? "preview.completenessFractionCreate" : "preview.completenessFraction", {
              completed: completenessInsight.completedCount,
              total: completenessInsight.totalCount,
            })}
          </p>
        </div>
      </div>
    </aside>
  );
}
