// The organization folder the FDE door's picture opens: the template that makes a folder an
// organization folder plus one seat, in memory. Every organization command answers what the
// organization-documents crate printed for its committed English fixture folder on its fixture day,
// so nothing in the picture is typed for it.
import { readFileSync } from "node:fs";
import path from "node:path";

import { REPO } from "./capture-context.mjs";

/** The day the crate's fixture answers were printed on; the capture browser's clock is pinned to it. */
export const ORGANIZATION_FIXTURE_DAY = "2026-11-25";

const read = (relative) => readFileSync(path.join(REPO, relative), "utf8");
const json = (relative) => JSON.parse(read(relative));
const GOLDEN = "src-tauri/crates/organization-documents/tests/fixtures";
const E2E = "tests/e2e/organization";

export function organizationFolder() {
  return new Map([
    ["organization/_template.md", read("templates/organization/_template.md")],
    ["organization/roles/claims-team-lead.md", "---\ntype: role\ntitle: Claims team lead\n---\n\nLeads the claims team.\n"],
  ]);
}

/**
 * The read-only organization commands the Map and the screens it opens from call, each answered
 * from a committed fixture: the overview and the map the crate printed (`tests/e2e/organization`),
 * the rest its golden files. `organization_map` keeps a held position as the command does.
 */
export function organizationAnswers({ unread = null } = {}) {
  const read = { overview: json(`${E2E}/fixture-overview.json`), map: json(`${E2E}/fixture-map.json`) };
  const { overview, map } = unread ? beforeReading(read, unread) : read;
  const deliverables = json(`${GOLDEN}/deliverables.json`);
  return {
    organization_overview: () => overview,
    organization_map: (input) => {
      const held = new Map((input.held ?? []).map((position) => [position.slug, position]));
      return {
        ...map,
        documents: map.documents.map((document) => {
          const kept = held.get(document.slug);
          return kept ? { ...document, x: kept.x, y: kept.y } : document;
        }),
      };
    },
    organization_chart: () => json(`${GOLDEN}/organization-chart.json`),
    organization_report: () => json(`${GOLDEN}/organization-report.json`),
    organization_today: () => json(`${GOLDEN}/organization-today.json`),
    organization_certainty: () => json(`${GOLDEN}/organization-certainty.json`),
    organization_measures: () => json(`${GOLDEN}/organization-measures.json`),
    organization_flow: () => json(`${GOLDEN}/organization-flow.json`),
    organization_deliverables: () => ({ items: deliverables.items, documents: [] }),
    organization_map_find: () => [],
    organization_log_read: () => null,
  };
}

/**
 * Fails a clipped shot that declares a mark when the mark was not found or lies outside the crop: a
 * shot taken anyway would show a panel about a document the picture does not show.
 */
export function checkMark(name, clip, mark, margin = 0) {
  if (!mark) throw new Error(`${name}: the open document's mark was not found on the map`);
  if (!holdsPoint(clip, mark, margin)) {
    throw new Error(`${name}: the open document's mark (${Math.round(mark.x)}, ${Math.round(mark.y)}) is outside the crop ${JSON.stringify(clip)}`);
  }
}

/**
 * Whether a point lies inside a crop with `margin` CSS pixels to spare on every side: the picture
 * must hold the open document's mark, or it shows a panel about a document it does not show.
 */
export function holdsPoint(crop, point, margin = 0) {
  return (
    point.x >= crop.x + margin &&
    point.x <= crop.x + crop.width - margin &&
    point.y >= crop.y + margin &&
    point.y <= crop.y + crop.height - margin
  );
}

/**
 * The overview and map as they stood before one source was read into one document: that source's
 * claims leave the document, an answer left with no claim leaves its relation, and the map's lines
 * and the Accounts differ list follow what remains. Every other document keeps the crate's answer,
 * and every position stays, as the map holds positions while a folder changes.
 */
export function beforeReading({ overview, map }, { slug, source }) {
  const document = overview.documents.find((candidate) => candidate.slug === slug);
  if (!document) throw new Error(`${slug} is not in the overview`);
  const relations = document.relations
    .map((relation) => ({
      ...relation,
      answers: relation.answers
        .map((answer) => ({ ...answer, claims: answer.claims.filter((claim) => claim.source !== source) }))
        .filter((answer) => answer.claims.length > 0),
    }))
    .filter((relation) => relation.answers.length > 0);
  if (JSON.stringify(relations) === JSON.stringify(document.relations)) throw new Error(`${source} says nothing in ${slug}`);
  const standing = (says) => relations.find((relation) => relation.says === says)?.answers.filter((answer) => answer.standing) ?? [];
  const lineOf = new Map(
    relations.flatMap((relation) => relation.answers.filter((answer) => answer.to).map((answer) => [`${relation.says}>${answer.to}`, { relation, answer }])),
  );
  const links = map.links.flatMap((link) => {
    if (link.from !== slug) return [link];
    const kept = lineOf.get(`${link.says}>${link.to}`);
    if (!kept) return [];
    const bases = [...new Set(kept.answer.claims.map((claim) => claim.basis))];
    return [{ ...link, bases: link.bases.filter((basis) => bases.includes(basis)), differs: kept.relation.one && standing(link.says).length > 1 }];
  });
  // A line that left takes one from the degree of each of its ends.
  const lost = new Map();
  for (const link of map.links.filter((candidate) => !links.some((kept) => kept.from === candidate.from && kept.to === candidate.to && kept.says === candidate.says))) {
    for (const end of [link.from, link.to]) lost.set(end, (lost.get(end) ?? 0) + 1);
  }
  return {
    overview: {
      ...overview,
      documents: overview.documents.map((candidate) => (candidate === document ? { ...document, relations } : candidate)),
      accountsDiffer: overview.accountsDiffer.filter((entry) => entry.slug !== slug || standing(entry.says).length > 1),
    },
    map: { ...map, links, documents: map.documents.map((candidate) => (lost.has(candidate.slug) ? { ...candidate, degree: candidate.degree - lost.get(candidate.slug) } : candidate)) },
  };
}
