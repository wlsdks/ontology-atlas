import organizationTemplate from '../../../../templates/organization/_template.md?raw';

import { ORGANIZATION_DIR } from '../vault-document/parse-frontmatter';

/**
 * The shape every organization document keeps, handed to each writer as `organization/_template.md`.
 * One English text, like the wiki's template: `docs/ONTOLOGY-ATLAS-SPEC.md` section 12 holds the same words.
 */
export const ORGANIZATION_TEMPLATE: string = organizationTemplate;

export const ORGANIZATION_TEMPLATE_PATH = `${ORGANIZATION_DIR}/_template.md`;
