import organizationTemplate from '../../../../templates/organization/_template.md?raw';

import { isNotFoundError } from './vault-sidecar';

/** Where an organization folder keeps its documents; they never carry `kind:` and no code reader reads them. */
const ORGANIZATION_DIR = 'organization';

/** Whether a document lives in the organization folder, `_template.md` and `_log.md` included. */
export function isOrganizationDocumentSlug(slug: string): boolean {
  return slug.startsWith(`${ORGANIZATION_DIR}/`);
}

/**
 * The shape every organization document keeps, handed to each writer as `organization/_template.md`.
 * One English text, like the wiki's template: `docs/ONTOLOGY-ATLAS-SPEC.md` section 12 holds the same words.
 */
export const ORGANIZATION_TEMPLATE: string = organizationTemplate;

export const ORGANIZATION_TEMPLATE_PATH = `${ORGANIZATION_DIR}/_template.md`;

const TEMPLATE_FILE_NAME = '_template.md';

/** Absent and written; present with another text and replaced; already the app's text. */
export type ShapeFileRefresh = 'written' | 'replaced' | 'current';

/**
 * Makes the folder's shape file the app's text before a request hands it to an agent: a folder
 * made before the shape grew keeps the file it was given, and an agent follows what it is handed.
 * The file is the app's, so one a person edited is replaced too; the answer says which happened,
 * so a replacement is never silent. A failed read or write rejects.
 */
export async function refreshOrganizationShapeFile(root: FileSystemDirectoryHandle): Promise<ShapeFileRefresh> {
  const folder = await root.getDirectoryHandle(ORGANIZATION_DIR, { create: true });
  let file: FileSystemFileHandle | null = null;
  try {
    file = await folder.getFileHandle(TEMPLATE_FILE_NAME);
  } catch (error) {
    if (!isNotFoundError(error)) throw error;
  }
  if (file && (await (await file.getFile()).text()) === ORGANIZATION_TEMPLATE) return 'current';
  const target = file ?? (await folder.getFileHandle(TEMPLATE_FILE_NAME, { create: true }));
  const writable = await target.createWritable();
  await writable.write(ORGANIZATION_TEMPLATE);
  await writable.close();
  return file ? 'replaced' : 'written';
}
