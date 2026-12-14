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
export function organizationAnswers() {
  const overview = json(`${E2E}/fixture-overview.json`);
  const map = json(`${E2E}/fixture-map.json`);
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

