import { expect, it } from 'vitest';

import { noteCodeFolder } from '@/shared/lib/vault-folder/project-vault-dir';
import { landingOfFolder } from './folder-landing';

const nothing = { map: false, wiki: false, organization: false, organizationDocuments: false, sources: false };

it('opens code without a map on Work, and keeps the map for code that has one and for an empty folder', () => {
  noteCodeFolder('/work/shop', 'beside');
  noteCodeFolder('/work/mapped');
  expect(landingOfFolder('/work/shop', nothing)).toBe('workStatus');
  expect(landingOfFolder('/work/shop', { ...nothing, map: true }), 'its notes are samples').toBe('workStatus');
  expect(landingOfFolder('/work/mapped', { ...nothing, map: true })).toBeNull();
  expect(landingOfFolder('/work/mapped', nothing), 'its last concept went').toBeNull();
  expect(landingOfFolder('/work/empty', nothing)).toBeNull();
  expect(landingOfFolder('/work/shop', null)).toBeNull();
  expect(landingOfFolder('/work/shop', { ...nothing, wiki: true })).toBe('library');
});
