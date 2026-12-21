import { DEFAULT_SERVICE_ROUND_LIMIT, type RoundPlaceService } from '@/entities/library-round';
import { quotedLine } from '@/shared/lib/agent-request/data-block';
import { untrustedTextNotice } from '@/shared/lib/agent-request/untrusted-text';

/**
 * The one agent turn a service pass spends: refresh known documents, look for new ones, write
 * pages, nothing else. The Compile brief rides verbatim, and all places go in one turn so the
 * pass costs the one turn the person approved.
 */

export interface ServiceRoundBriefInput {
  /** The service places this round watches, in the order the person added them. */
  places: readonly RoundPlaceService[];
  /** The open folder, absolute. */
  vaultRoot: string;
  /** Vault-relative paths under `sources/` whose frontmatter `source_url` belongs to a service. */
  knownSources: readonly string[];
  /** Folders the vault place limits the pass to; `[]` is the whole folder. */
  vaultPaths?: readonly string[];
  limit?: number;
  /** The Compile brief for this folder, appended verbatim, or null when nothing needs a page yet. */
  compileBrief: string | null;
  now: Date;
}

/** "confluence (ENG space)" / "confluence" — the way a sentence names one place. */
function servicePlaceSentence(place: RoundPlaceService): string {
  const location = place.location?.trim();
  return location ? `${place.connectorName} (${location})` : place.connectorName;
}

export function buildServiceRoundBrief({
  places,
  vaultRoot,
  knownSources,
  vaultPaths = [],
  limit = DEFAULT_SERVICE_ROUND_LIMIT,
  compileBrief,
  now,
}: ServiceRoundBriefInput): string {
  const fetchedAt = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const known = knownSources.length > 0 ? knownSources.map((path) => `- ${quotedLine(path)}`).join('\n') : '- (none yet)';
  const named = places.map((place) => servicePlaceSentence(place));
  const servers = places.map((place) => `"${place.connectorName}"`).join(', ');
  const lookLines = places.map((place, index) => {
    const where = place.location?.trim();
    const query = place.query?.trim();
    const scope = where ? `limited to ${where}` : 'wherever that connector reaches';
    return query
      ? `   ${index + 1}. ${place.connectorName}, ${scope}: search for ${query}.`
      : `   ${index + 1}. ${place.connectorName}, ${scope}: do not search for new documents; refresh only what is already here.`;
  });
  const folders =
    vaultPaths.length > 0
      ? ` Only pages under ${vaultPaths.join(', ')} are yours to write in this pass.`
      : '';

  const lines = [
    `This is an unattended Library round reading ${named.join(' and ')}, using the MCP servers attached as ${servers}. Nobody is at the screen; do not ask questions, and do not wait for an answer. Every path below is relative to ${quotedLine(vaultRoot)}.`,
    '',
    untrustedTextNotice('en'),
    '',
    `1. Refresh what is already here. For each file listed below, read its frontmatter source_url, fetch the current version from the service it came from, and compare the body with the file. If the body differs, overwrite that file with the current body, keep its heading and frontmatter, and set fetched_at to ${fetchedAt}. If it is unchanged, leave the file untouched. If a document no longer exists at its address, leave the file as it is and say so in your reply.`,
    known,
    '',
    `2. Look for what is new, one place at a time. For each result not already here (compare source_url), at most ${limit} across this whole pass, write a Markdown file under sources/ with the original title as the heading, the body as it reads, and source_url and fetched_at (${fetchedAt}) in the frontmatter.`,
    ...lookLines,
    '',
    compileBrief
      ? `3. Then write or revise the wiki page for every source you changed or added, following the Compile brief below exactly. A page you write from a changed source is a redraft: status stays draft.${folders}`
      : `3. If you changed or added a source, write or revise its wiki page following the folder's wiki template under wiki/_template.md, status draft, one page per source, every claim cited.${folders}`,
    '',
    `Do not create, edit or delete anything outside sources/ and wiki/. Do not modify the ontology. Do not modify or delete retained answers under wiki/answers/. Do not call any tool of ${named.join(' or ')} that creates, edits or deletes there: this round reads. Do not call a connector this round did not name. End your reply with one line per file you changed or added, and one line naming anything you could not fetch.`,
  ];
  if (compileBrief) {
    // The round states the notice above its own instructions; the attached brief's copy is dropped.
    const attached = (['en', 'ko'] as const).reduce((text, language) => text.replace(`${untrustedTextNotice(language)}\n\n`, ''), compileBrief);
    lines.push('', '---', '', attached);
  }
  return lines.join('\n');
}
