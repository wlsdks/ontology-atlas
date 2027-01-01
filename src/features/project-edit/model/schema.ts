import { z } from "zod";
import type { Project, ProjectInput } from "@/entities/project";

function isValidDateOnly(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime());
}

function parseDateOnly(value?: string) {
  if (!value) return undefined;
  return new Date(`${value}T00:00:00.000Z`);
}

function toDateInputValue(date?: Date) {
  if (!date) return "";
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export const projectFormSchema = z
  .object({
    slug: z
      .string()
      .min(1, "validation.slugRequired")
      .regex(/^[\p{L}\p{N}-]+$/u, "validation.slugFormat"),
    name: z.string().min(1, "validation.nameRequired"),
    nameEn: z.string().optional(),
    // Category and status are dynamic and may extend to a vault-frontmatter-based taxonomy,
    // so they stay free strings. The caller (ProjectForm) validates existence against the taxonomy.
    category: z.string().min(1, "validation.categoryRequired"),
    status: z.string().min(1, "validation.statusRequired"),
    description: z.string().min(1, "validation.descriptionRequired"),
    tagsCsv: z.string().optional(),
    stackCsv: z.string().optional(),
    dependencies: z.array(z.string()).default([]),
    owner: z.string().optional(),
    icon: z.string().optional(),
    startedAt: z.string().optional(),
    launchedAt: z.string().optional(),
    isHub: z.boolean(),
  })
  .superRefine((values, ctx) => {
    if (values.startedAt && !isValidDateOnly(values.startedAt)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["startedAt"],
        message: "validation.invalidStartDate",
      });
    }

    if (values.launchedAt && !isValidDateOnly(values.launchedAt)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["launchedAt"],
        message: "validation.invalidLaunchDate",
      });
    }

    if (
      values.startedAt &&
      values.launchedAt &&
      isValidDateOnly(values.startedAt) &&
      isValidDateOnly(values.launchedAt) &&
      parseDateOnly(values.launchedAt)!.getTime() <
        parseDateOnly(values.startedAt)!.getTime()
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["launchedAt"],
        message: "validation.launchBeforeStart",
      });
    }
  });

export type ProjectFormValues = z.infer<typeof projectFormSchema>;

/**
 * A form-only value that stops a full edit from inventing a taxonomy fact the existing
 * project lacked. It must be turned back into `undefined` before reaching the serializer.
 */
export const PRESERVE_MISSING_TAXONOMY_VALUE =
  "__ontology_atlas_preserve_missing__";

function nextDuplicateSlug(
  baseSlug: string,
  existingSlugs: Set<string>,
): string {
  let attempt = `${baseSlug}-copy`;
  let index = 2;
  while (existingSlugs.has(attempt)) {
    attempt = `${baseSlug}-copy-${index}`;
    index += 1;
  }
  return attempt;
}

export function projectToFormValues(project: Project): ProjectFormValues {
  return {
    slug: project.slug,
    name: project.name,
    nameEn: project.displayNames?.en ?? "",
    category: project.category ?? PRESERVE_MISSING_TAXONOMY_VALUE,
    status: project.status ?? PRESERVE_MISSING_TAXONOMY_VALUE,
    description: project.description,
    tagsCsv: project.tags.join(", "),
    stackCsv: project.stack.join(", "),
    dependencies: [...project.dependencies],
    owner: project.owner ?? "",
    icon: project.icon ?? "",
    startedAt: toDateInputValue(project.timeline?.startedAt),
    launchedAt: toDateInputValue(project.timeline?.launchedAt),
    isHub: project.isHub ?? false,
  };
}

export function duplicateProjectToFormValues(
  project: Project,
  existingSlugs: Iterable<string>,
): ProjectFormValues {
  return {
    ...projectToFormValues(project),
    // A copy is renamed, and screens in English would go on calling it by the first project's name.
    nameEn: "",
    slug: nextDuplicateSlug(project.slug, new Set(existingSlugs)),
  };
}

export function formValuesToProjectInput(
  values: ProjectFormValues,
  position?: { x: number; y: number },
): ProjectInput {
  const splitCsv = (s?: string): string[] =>
    s
      ? s
          .split(",")
          .map((v) => v.trim())
          .filter(Boolean)
      : [];

  return {
    slug: values.slug,
    name: values.name,
    nameEn: values.nameEn || undefined,
    category:
      values.category === PRESERVE_MISSING_TAXONOMY_VALUE
        ? undefined
        : values.category,
    status:
      values.status === PRESERVE_MISSING_TAXONOMY_VALUE
        ? undefined
        : values.status,
    description: values.description,
    tags: splitCsv(values.tagsCsv),
    stack: splitCsv(values.stackCsv),
    dependencies: values.dependencies,
    owner: values.owner || undefined,
    icon: values.icon || undefined,
    timeline: {
      startedAt: parseDateOnly(values.startedAt),
      launchedAt: parseDateOnly(values.launchedAt),
    },
    isHub: values.isHub,
    position,
  };
}
