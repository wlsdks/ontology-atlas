import type { VaultDoc } from "@/entities/docs-vault";
import type { Project } from "@/entities/project";
import { buildExcerpt } from "@/shared/lib/vault-document/parse-frontmatter";
import { compactOntologyDescription } from "@/shared/lib/concept-display/ontology-description";

/**
 * Only what a person wrote as a description reaches the screen, never the entity layer's
 * fallback (`doc.definitionPreview`), which seats memos on cards. The one rule for the card body
 * and the recent-activity row, cut at the first sentence like the hero (`compactOntologyDescription`).
 */
export function resolveAuthoredDescription(
  doc: VaultDoc | null | undefined,
  project?: Pick<Project, "name" | "displayNames"> | null,
): string | null {
  const raw = doc?.frontmatter?.description;
  if (typeof raw === "string" && raw.trim().length > 0) {
    return compactOntologyDescription(raw.trim()) ?? null;
  }
  return resolveBodyDefinition(doc, project);
}

/**
 * The body's first sentence only when it names the project (title or any display name), the
 * shape of the definition the construction card asks for; a memo names nothing and is refused.
 */
function resolveBodyDefinition(
  doc: VaultDoc | null | undefined,
  project?: Pick<Project, "name" | "displayNames"> | null,
): string | null {
  if (!doc || !project) return null;
  // One more than the excerpt's 320, for its ellipsis: a sentence cut there must keep that mark and be refused.
  const sentence = compactOntologyDescription(buildExcerpt(doc.definitionPreview ?? '', 320), 321);
  // A sentence that does not end inside the preview is a cut, not a definition.
  if (!sentence || !/[.!?。！？]$/u.test(sentence)) return null;
  const names = [project.name, doc.title, ...Object.values(project.displayNames ?? {})]
    .map((name) => (typeof name === "string" ? name.trim().toLowerCase() : ""))
    .filter((name) => name.length > 0);
  const opening = sentence.toLowerCase();
  return names.some((name) => opening.startsWith(name)) ? sentence : null;
}
