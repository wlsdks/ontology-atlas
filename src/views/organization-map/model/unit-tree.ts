import { familyHues, type OrganizationMapDocument } from '@/widgets/organization-map';
import { nameOrder } from '@/shared/lib/locale-text/text-order';

/** One unit in the list: its depth under the top-level unit, what its subtree holds, and its family's hue. */
export interface UnitRow {
  slug: string;
  title: string;
  depth: number;
  /** Every document its subtree holds (the map's own count). */
  count: number;
  hue: number;
}

/**
 * The units as a short tree: each top-level unit by title, its children under it by title, depth
 * first; units whose parents loop are listed once, the first by title at the top. O(u log u).
 */
export function unitTree(documents: readonly OrganizationMapDocument[], locale: string): UnitRow[] {
  const units = documents.filter((document) => document.type === 'unit');
  const slugs = new Set(units.map((unit) => unit.slug));
  const children = new Map<string, OrganizationMapDocument[]>();
  const tops: OrganizationMapDocument[] = [];
  for (const unit of units) {
    const parent = unit.unit?.parent ?? null;
    if (parent && slugs.has(parent) && parent !== unit.slug) {
      const list = children.get(parent);
      if (list) list.push(unit);
      else children.set(parent, [unit]);
    } else tops.push(unit);
  }
  const byName = nameOrder(locale);
  const byTitle = (a: OrganizationMapDocument, b: OrganizationMapDocument) => byName(a.title, b.title) || (a.slug < b.slug ? -1 : 1);
  const hues = familyHues(documents, 4);
  const rows: UnitRow[] = [];
  const listed = new Set<string>();
  const walk = (unit: OrganizationMapDocument, depth: number, hue: number) => {
    if (listed.has(unit.slug)) return;
    listed.add(unit.slug);
    const subtree = unit.unit?.subtree;
    const count = subtree ? Object.values(subtree).reduce((sum, each) => sum + each, 0) : 0;
    rows.push({ slug: unit.slug, title: unit.title, depth, count, hue });
    for (const child of (children.get(unit.slug) ?? []).sort(byTitle)) walk(child, depth + 1, hue);
  };
  for (const top of tops.sort(byTitle)) walk(top, 0, hues.get(top.family ?? top.slug) ?? hues.get(top.slug) ?? 0);
  // Units whose parents loop are reached from no top: each starts where the walk first meets it.
  for (const unit of units.slice().sort(byTitle)) walk(unit, 0, hues.get(unit.family ?? unit.slug) ?? 0);
  return rows;
}
