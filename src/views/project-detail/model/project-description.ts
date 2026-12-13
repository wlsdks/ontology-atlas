import { type VaultDoc, writtenDescription } from "@/entities/docs-vault";
import { compactOntologyDescription } from "@/shared/lib/concept-display/ontology-description";

const BORROWED_SENTENCE_MAX_CHARS = 320;

export interface ProjectDescription {
  /** Whole and as written: the field opens on exactly this, so a save never drops an unseen word. */
  text: string;
  /** Whether `describeProject` replaces these words; a sentence borrowed from a section is only shown. */
  editable: boolean;
}

/** The frontmatter description, else the document's first paragraph, else a sentence of `lead`. */
export function resolveProjectDescription(
  doc: Pick<VaultDoc, "frontmatter" | "definitionPreview" | "definitionUnread"> | null | undefined,
  project: { description: string },
  lead: string | null | undefined,
): ProjectDescription {
  const own = doc && (writtenDescription(doc) ?? doc.definitionPreview?.trim());
  if (own) return { text: own, editable: true };
  const borrowed = compactOntologyDescription(lead, BORROWED_SENTENCE_MAX_CHARS) ?? "";
  if (!doc) return { text: project.description.trim() || borrowed, editable: false };
  return { text: borrowed, editable: !borrowed && !doc.definitionUnread };
}
