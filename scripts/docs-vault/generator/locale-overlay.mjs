// A bundled sample's overlay in a reader's language: `samples/<name>.<locale>/` holds translated
// copies of some of the sample's files at the same paths. It sits beside the sample, never in it,
// because the sample is itself an ontology folder the app and the MCP server open. The build ships
// only those documents, and the app lays them over the English manifest by slug.
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { importTypeScriptModule } from '../../lib/import-typescript-module.mjs';
import { parseFrontmatter } from '../../../src/shared/lib/vault-document/frontmatter-codec.mjs';

/** Frontmatter an overlay may translate; every other key must match the English file. */
const TRANSLATED_FRONTMATTER = new Set(['description', 'review_note']);

/** A locale as an overlay folder's suffix spells it: two lowercase letters. */
const LOCALE = /^[a-z]{2}$/;

/** The overlay folders beside `sampleDirectory` (`storefront.ko`), each with its locale, sorted by locale. */
export function sampleOverlays(sampleDirectory) {
  const parent = path.dirname(sampleDirectory);
  const prefix = `${path.basename(sampleDirectory)}.`;
  return readdirSync(parent, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith(prefix) && LOCALE.test(entry.name.slice(prefix.length)))
    .map((entry) => ({ locale: entry.name.slice(prefix.length), directory: path.join(parent, entry.name) }))
    .sort((a, b) => (a.locale < b.locale ? -1 : 1));
}

function sameValue(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function sameLinkSet(left = [], right = []) {
  return sameValue([...new Set(left)].sort(), [...new Set(right)].sort());
}

/** The sentence naming why one overlay document cannot lie over its English document, or null. */
function overlayProblem(overlayDoc, baseDoc, locale) {
  const where = `samples/<sample>.${locale}/${overlayDoc.slug}.md`;
  if (!baseDoc) return `${where} has no English file at the same path`;
  const keys = new Set([...Object.keys(baseDoc.frontmatter), ...Object.keys(overlayDoc.frontmatter)]);
  for (const key of keys) {
    if (TRANSLATED_FRONTMATTER.has(key)) continue;
    if (!sameValue(baseDoc.frontmatter[key], overlayDoc.frontmatter[key])) {
      return `${where} changes frontmatter \`${key}\`; only ${[...TRANSLATED_FRONTMATTER].join(' and ')} are translated`;
    }
  }
  // The English manifest's backlinks stay true only while a translation links the same documents.
  if (!sameLinkSet(baseDoc.linksOut, overlayDoc.linksOut)) {
    return `${where} links other documents than its English file`;
  }
  return null;
}

/**
 * The overlay a locale ships: its scanned documents, each keeping the English document's path,
 * day stamp and revision (a translation is not a change to the store), and their raw Markdown.
 * Throws with every problem named when an overlay document cannot lie over its English one.
 * O(overlay documents × their frontmatter keys).
 */
export function buildLocaleOverlay({ baseManifest, overlayManifest, overlayContent, locale }) {
  const baseBySlug = new Map(baseManifest.docs.map((doc) => [doc.slug, doc]));
  const problems = [];
  const docs = [];
  const content = {};
  for (const overlayDoc of overlayManifest.docs) {
    const baseDoc = baseBySlug.get(overlayDoc.slug);
    const problem = overlayProblem(overlayDoc, baseDoc, locale);
    if (problem) {
      problems.push(problem);
      continue;
    }
    const translated = { ...overlayDoc };
    delete translated.revision;
    docs.push({
      ...translated,
      path: baseDoc.path,
      updatedAt: baseDoc.updatedAt,
      ...(baseDoc.revision ? { revision: baseDoc.revision } : {}),
      headings: [],
    });
    content[overlayDoc.slug] = overlayContent[overlayDoc.slug];
  }
  if (problems.length > 0) {
    throw new Error(`[docs-vault] the ${locale} sample overlay does not match the sample:\n  ${problems.join('\n  ')}`);
  }
  return { locale, docs, content };
}

/** The app's review rule, or null in a bare worktree, where the `prepare` hook copies the build without `src/`. */
async function loadReviewRule() {
  try {
    return await importTypeScriptModule(new URL('../../../src/entities/docs-vault/lib/review.ts', import.meta.url));
  } catch {
    return null;
  }
}

/**
 * The overlay with each review that is current on the English document current on its translation.
 * A review binds a digest of the document's words, so a translated copy carrying the English digest
 * would read as changed after its review. A review the English document has outlived keeps its
 * digest, so both languages say the same. Only the shipped copy is rebound; the overlay file keeps
 * the English digest. O(reviewed overlay documents × their length).
 */
export async function withCarriedReviews(overlay, baseContent) {
  const reviewed = overlay.docs.filter((doc) => doc.frontmatter.reviewed_digest);
  const rule = reviewed.length > 0 ? await loadReviewRule() : null;
  if (!rule) return overlay;
  const digests = new Map();
  for (const { slug } of reviewed) {
    const english = parseFrontmatter(baseContent[slug]);
    if ((await rule.reviewCurrentness(english.frontmatter, english.body)) !== 'current') continue;
    const translated = parseFrontmatter(overlay.content[slug]);
    digests.set(slug, await rule.reviewDigest(translated.frontmatter, translated.body));
  }
  return {
    ...overlay,
    docs: overlay.docs.map((doc) => (digests.has(doc.slug)
      ? { ...doc, frontmatter: { ...doc.frontmatter, reviewed_digest: digests.get(doc.slug) } }
      : doc)),
    content: Object.fromEntries(Object.entries(overlay.content).map(([slug, raw]) => [
      slug,
      digests.has(slug) ? raw.replace(/^reviewed_digest: .*$/m, `reviewed_digest: ${digests.get(slug)}`) : raw,
    ])),
  };
}
