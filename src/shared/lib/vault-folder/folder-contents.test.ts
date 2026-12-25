import { describe, expect, it } from 'vitest';

import type { FolderContents } from '../open-vault/open-vault-protocol';
import { plainDocumentCount } from './folder-contents';

const NOTES: FolderContents = {
  docCount: 3,
  conceptCount: 0,
  organizationDocumentCount: 0, taughtJobCount: 0, taughtJobNames: [],
  sourceCount: 0,
  folderKind: null,
  shape: { map: false, wiki: false, organization: false, organizationDocuments: false, sources: false },
};
const count = (over: Partial<FolderContents>) => plainDocumentCount({ contents: { ...NOTES, ...over } });

describe('plainDocumentCount', () => {
  it('counts the documents of a folder of plain notes', () => {
    expect(count({})).toBe(3);
    expect(plainDocumentCount(null)).toBe(0);
  });

  it('is 0 once the folder has a concept or a shape some screen reads', () => {
    expect(count({ conceptCount: 1 })).toBe(0);
    for (const part of ['map', 'wiki', 'organization'] as const) expect(count({ shape: { ...NOTES.shape, [part]: true } }), part).toBe(0);
  });
});
