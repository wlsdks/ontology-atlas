import type { OrganizationOverview, OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { bandOf, differKey, findingsByDocument, standsAlone, type FindingsByDocument } from './work-bands';

/** Up to this many bands stand open on arrival; of more, the first does and the rest are lines. */
const OPEN_BANDS = 6;

/**
 * The bands as they were ordered when the person arrived, or when a reading this page started ended.
 * A ruling, an outcome or a changed file moves none of them: what is new is added at the end of its
 * part, and `findings` remembers every place that was one, so a settled one keeps its row.
 */
export interface HeldBands {
  works: readonly string[];
  unattached: readonly string[];
  /** The bands are lines a person opens, because there are too many to stand open. */
  folds: boolean;
  /** Of the lines, the one that stands open unasked. */
  first: string | null;
  /** The one disagreement of the page that is drawn unasked. */
  compared: string | null;
  findings: ReadonlySet<string>;
  /** Bands a reading brought, which come in once with motion. */
  fresh: ReadonlySet<string>;
}

const findingKeys = (overview: OrganizationOverview) => [
  ...overview.accountsDiffer.map(({ slug, says }) => differKey(slug, says)),
  ...overview.pastDue.map(({ slug }) => `pastDue\u0000${slug}`),
];

/** The documents outside every work that get a band, in their order. */
const alone = (slugs: readonly string[], findings: FindingsByDocument, documents: ReadonlyMap<string, OverviewDocument>, held: ReadonlySet<string>) =>
  slugs.filter((slug) => standsAlone(bandOf({ slug, isWork: false, holds: [{ slug, alsoIn: [] }] }, findings, documents, held)));

/**
 * The order as the folder has it now. `before` is what stood on the page when a reading began: what a
 * person had in front of them then does not fold by itself.
 */
export function arrangeBands(overview: OrganizationOverview, documents: ReadonlyMap<string, OverviewDocument>, before: HeldBands | null = null): HeldBands {
  const findings = findingsByDocument(overview);
  const held = new Set(findingKeys(overview));
  const works = overview.workBands.map(({ work }) => work);
  const unattached = alone(overview.unattached, findings, documents, held);
  let compared: string | null = null;
  for (const { work, holds } of overview.workBands) {
    compared ??= bandOf({ slug: work, isWork: true, holds }, findings, documents, held).differs[0]?.key ?? null;
    if (compared) break;
  }
  if (!compared) {
    const first = unattached.find((slug) => findings.differ.has(slug));
    if (first) compared = bandOf({ slug: first, isWork: false, holds: [{ slug: first, alsoIn: [] }] }, findings, documents, held).differs[0]?.key ?? null;
  }
  if (before?.compared && held.has(before.compared)) compared = before.compared;
  const all = [...works, ...unattached];
  const stood = new Set(before ? [...before.works, ...before.unattached] : []);
  return {
    works,
    unattached,
    folds: before?.folds !== false && all.length > OPEN_BANDS,
    first: before?.first && all.includes(before.first) ? before.first : all[0] ?? null,
    compared,
    findings: held,
    fresh: new Set(before ? all.filter((slug) => !stood.has(slug)) : []),
  };
}

/** The same order with what the folder holds now and did not then; `held` itself when nothing is new. */
export function withNewBands(held: HeldBands, overview: OrganizationOverview, documents: ReadonlyMap<string, OverviewDocument>): HeldBands {
  const keys = findingKeys(overview).filter((key) => !held.findings.has(key));
  const findings = keys.length > 0 ? new Set([...held.findings, ...keys]) : held.findings;
  const missing = (now: readonly string[], then: readonly string[]) => {
    const stood = new Set(then);
    return now.filter((slug) => !stood.has(slug));
  };
  const works = missing(overview.workBands.map(({ work }) => work), held.works);
  const outside = missing(overview.unattached, held.unattached);
  const unattached = outside.length > 0 ? alone(outside, findingsByDocument(overview), documents, findings) : [];
  if (keys.length + works.length + unattached.length === 0) return held;
  return { ...held, works: [...held.works, ...works], unattached: [...held.unattached, ...unattached], findings };
}
