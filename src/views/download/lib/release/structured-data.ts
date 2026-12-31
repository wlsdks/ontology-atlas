import { SITE_URL } from '@/shared/config';
import { GITHUB_REPO_URL } from '@/shared/config/site/social-links';
import { SITE_ORGANIZATION_REF } from '@/shared/config/site/site-entity';
import { ogImagePath } from '@/shared/lib/public-pages/page-metadata';
import { pictureFile } from '../play/pictures';
import { RELEASE_MIN_MACOS, RELEASE_MIN_WINDOWS } from './release-facts';
import { filesFor, RELEASE_FILES, type ReleaseFiles, type SitePlatform } from './release-files';

/** The systems a release has a file for, as a search engine names them. */
const SYSTEM: Record<SitePlatform, string> = { mac: RELEASE_MIN_MACOS, windows: RELEASE_MIN_WINDOWS, linux: 'Linux' };
const PLATFORMS = ['mac', 'windows', 'linux'] as const;

/**
 * The app's `SoftwareApplication` schema (the root `WebSite` one describes the site). Version,
 * URL and size appear only once published: a false claim here is indexed and penalised.
 * Price 0 is a fact: MIT, with no payment surface.
 */
/** `naming` is the brand as this locale reads it and the words its searchers use. */
export function downloadStructuredData(locale: string, description: string, naming: { reading: string; keywords: string }, release: ReleaseFiles = RELEASE_FILES) {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Ontology Atlas',
    alternateName: [...new Set(['ontology-atlas', naming.reading])].filter((name) => name !== 'Ontology Atlas'),
    keywords: naming.keywords.split(/\s*[,，、]\s*/),
    applicationCategory: 'DeveloperApplication',
    operatingSystem: PLATFORMS.filter((platform) => filesFor(release, platform).length > 0).map((platform) => SYSTEM[platform]),
    description,
    url: `${SITE_URL}/${locale}/download/`,
    inLanguage: locale,
    image: `${SITE_URL}${ogImagePath(locale, 'download')}`,
    // What an answer engine can cite beside the claim: a real screen of the app, and the guide.
    screenshot: `${SITE_URL}${pictureFile('wide-report', locale)}`,
    softwareHelp: { '@type': 'CreativeWork', url: `${SITE_URL}/${locale}/guide/` },
    sameAs: [GITHUB_REPO_URL],
    // The root layout declares the Organization once; this joins that node instead of restating it.
    author: SITE_ORGANIZATION_REF,
    publisher: SITE_ORGANIZATION_REF,
    license: 'https://opensource.org/licenses/MIT',
    isAccessibleForFree: true,
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
    },
    ...(release.published
      ? {
          softwareVersion: release.tag.replace(/^v/, ''),
          downloadUrl: release.files.map((file) => file.downloadUrl),
          releaseNotes: `${SITE_URL}/en/changelog/`,
          ...(release.publishedAt ? { datePublished: release.publishedAt } : {}),
        }
      : {}),
  };
}
