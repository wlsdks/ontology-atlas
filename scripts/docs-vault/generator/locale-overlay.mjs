// A bundled sample's overlay in a reader's language: `samples/<name>.<locale>/` holds translated
// copies of some of the sample's files at the same paths. It sits beside the sample, never in it,
// because the sample is itself an ontology folder the app and the MCP server open. The build ships
// only those documents, and the app lays them over the English manifest by slug.
import { readdirSync } from 'node:fs';
import path from 'node:path';

/**
 * Frontmatter an overlay may translate; every other key must match the English file. A review binds
 * a digest of the document's words, so a translation of a reviewed document carries its own.
 */
const TRANSLATED_FRONTMATTER = new Set(['description', 'review_note', 'reviewed_digest']);

/** Frontmatter whose values an overlay translates while its keys, the relations noted, stay the English file's. */
const TRANSLATED_VALUES = new Set(['relation_notes']);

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
    if (TRANSLATED_VALUES.has(key)) {
      if (!sameValue(Object.keys(baseDoc.frontmatter[key] ?? {}).sort(), Object.keys(overlayDoc.frontmatter[key] ?? {}).sort())) {
        return `${where} notes other relations in \`${key}\` than its English file`;
      }
      continue;
    }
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
