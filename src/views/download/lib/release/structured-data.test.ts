import { describe, expect, it } from 'vitest';

import { SITE_URL } from '@/shared/config';
import { GITHUB_REPO_URL } from '@/shared/config/site/social-links';
import { SITE_ORGANIZATION_ID } from '@/shared/config/site/site-entity';

import { RELEASE_FILES } from './release-files';
import { downloadStructuredData } from './structured-data';

const NAMING_KO = { reading: '온톨로지 아틀라스', keywords: '온톨로지, 지식 그래프' };
const NAMING_EN = { reading: 'Ontology Atlas', keywords: 'ontology, knowledge graph' };

describe('downloadStructuredData', () => {
  it('uses the same trailing-slash URL as the page canonical', () => {
    const data = downloadStructuredData('ko', '설명', NAMING_KO);
    expect(data.url).toBe(`${SITE_URL}/ko/download/`);
  });

  it('names every file the page offers, and only the systems that have one', () => {
    const all = downloadStructuredData('en', 'Description', NAMING_EN, RELEASE_FILES);
    expect(all.downloadUrl).toEqual(RELEASE_FILES.files.map((file) => file.downloadUrl));
    expect(all.operatingSystem).toHaveLength(new Set(RELEASE_FILES.files.map((file) => file.platform)).size);

    const mac = { ...RELEASE_FILES, files: RELEASE_FILES.files.filter((file) => file.platform === 'mac') };
    expect(downloadStructuredData('en', 'Description', NAMING_EN, mac).operatingSystem).toEqual(['macOS 14']);
    expect(downloadStructuredData('en', 'Description', NAMING_EN, { ...RELEASE_FILES, published: false })).not.toHaveProperty('downloadUrl');
  });

  it('ties the app to the repository and to the one site Organization by id', () => {
    const data = downloadStructuredData('en', 'Description', NAMING_EN);
    expect(data.sameAs).toContain(GITHUB_REPO_URL);
    expect(data.publisher).toEqual({ '@id': SITE_ORGANIZATION_ID });
    expect(data.author).toEqual({ '@id': SITE_ORGANIZATION_ID });
  });
});

describe('the brand as each language reads it', () => {
  it('names the local reading beside the canonical name, never repeating it', () => {
    expect(downloadStructuredData('ko', '설명', NAMING_KO).alternateName).toEqual(['ontology-atlas', '온톨로지 아틀라스']);
    expect(downloadStructuredData('en', 'Description', NAMING_EN).alternateName).toEqual(['ontology-atlas']);
  });
});
