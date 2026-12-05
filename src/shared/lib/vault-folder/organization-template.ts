import organizationTemplate from '../../../../templates/organization/_template.md?raw';

import { ORGANIZATION_DIR } from '../vault-document/parse-frontmatter';
import { isNotFoundError } from './vault-sidecar';

/**
 * The shape every organization document keeps, handed to each writer as `organization/_template.md`.
 * One English text, like the wiki's template: `docs/ONTOLOGY-ATLAS-SPEC.md` section 12 holds the same words.
 */
export const ORGANIZATION_TEMPLATE: string = organizationTemplate;

export const ORGANIZATION_TEMPLATE_PATH = `${ORGANIZATION_DIR}/_template.md`;

const TEMPLATE_FILE_NAME = '_template.md';
const TEMPLATE_SLUG = ORGANIZATION_TEMPLATE_PATH.slice(0, -'.md'.length);

export type ShapeFileRefresh = 'written' | 'current';

/**
 * Makes the folder's shape file the app's text before a request hands it to an agent: a folder
 * made before the shape grew keeps the file it was given, and an agent follows what it is handed.
 * `marks` hears the file's slug before the write, and again if the write fails, so the folder's
 * change toasts take it for the app's own bookkeeping. A failed read or write rejects.
 */
export async function refreshOrganizationShapeFile(
  root: FileSystemDirectoryHandle,
  marks: { beforeWrite: (slug: string) => void; afterFailure: (slug: string) => void },
): Promise<ShapeFileRefresh> {
  const folder = await root.getDirectoryHandle(ORGANIZATION_DIR, { create: true });
  let file: FileSystemFileHandle | null = null;
  try {
    file = await folder.getFileHandle(TEMPLATE_FILE_NAME);
  } catch (error) {
    if (!isNotFoundError(error)) throw error;
  }
  if (file && (await (await file.getFile()).text()) === ORGANIZATION_TEMPLATE) return 'current';
  marks.beforeWrite(TEMPLATE_SLUG);
  try {
    const target = file ?? (await folder.getFileHandle(TEMPLATE_FILE_NAME, { create: true }));
    const writable = await target.createWritable();
    await writable.write(ORGANIZATION_TEMPLATE);
    await writable.close();
  } catch (error) {
    marks.afterFailure(TEMPLATE_SLUG);
    throw error;
  }
  return 'written';
}
