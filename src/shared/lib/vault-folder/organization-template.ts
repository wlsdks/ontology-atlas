import organizationTemplate from '../../../../templates/organization/_template.md?raw';
import openingKo from '../../../../templates/organization/ko/_template-opening.md?raw';

import { openToChange } from './checked-save';

/** Where an organization folder keeps its documents; they never carry `kind:` and no code reader reads them. */
const ORGANIZATION_DIR = 'organization';

/** Whether a document lives in the organization folder, `_template.md` and `_log.md` included. */
export function isOrganizationDocumentSlug(slug: string): boolean {
  return slug.startsWith(`${ORGANIZATION_DIR}/`);
}

/**
 * The shape every organization document keeps, handed to each writer as `organization/_template.md`.
 * The rules are one English text, like the wiki's template, so every agent follows the same words;
 * `docs/ONTOLOGY-ATLAS-SPEC.md` section 12 holds them too.
 */
export const ORGANIZATION_TEMPLATE: string = organizationTemplate;

const ORGANIZATION_TEMPLATE_KO = `${openingKo}${organizationTemplate}`;

/**
 * The shape file for a folder made in `locale`. In Korean an introduction for the person who opens it
 * stands before the English rules; every other language gets the English, as the starter vault does.
 */
export function organizationTemplateFor(locale: string): string {
  return locale === 'ko' ? ORGANIZATION_TEMPLATE_KO : ORGANIZATION_TEMPLATE;
}

export const ORGANIZATION_TEMPLATE_PATH = `${ORGANIZATION_DIR}/_template.md`;

const TEMPLATE_FILE_NAME = '_template.md';

/** Absent and written; present with another text and replaced; already the app's text. */
export type ShapeFileRefresh = 'written' | 'replaced' | 'current';

/**
 * Makes the folder's shape file the app's text before a request hands it to an agent: a folder
 * made before the shape grew keeps the file it was given, and an agent follows what it is handed.
 * The file is the app's, so one a person edited is replaced too; the answer says which happened,
 * so a replacement is never silent. A current file in either language stays, so the app's language does not
 * rewrite a folder. A failed read or write rejects.
 */
export async function refreshOrganizationShapeFile(root: FileSystemDirectoryHandle, locale: string): Promise<ShapeFileRefresh> {
  const folder = await root.getDirectoryHandle(ORGANIZATION_DIR, { create: true });
  const file = await openToChange(folder, TEMPLATE_FILE_NAME);
  if (file.text === ORGANIZATION_TEMPLATE || file.text === ORGANIZATION_TEMPLATE_KO) return 'current';
  await file.write(organizationTemplateFor(locale));
  return file.text === null ? 'written' : 'replaced';
}
