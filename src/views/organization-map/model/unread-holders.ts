import { HOLDER_RELATIONS } from '@/shared/lib/organization/unread-files';
import type { OrganizationMapDocument } from '@/widgets/organization-map';

/**
 * The map's documents without a Not known yet mark for a holder whose own file could not be read
 * (`unread`): nobody having answered is not what the folder shows. A document left with no unknown
 * relation leaves the count of every unit above it too. The same array when nothing changes. O(n).
 */
export function withoutUnreadHolders(documents: OrganizationMapDocument[], unread: ReadonlySet<string>): OrganizationMapDocument[] {
  const known = new Map<string, OrganizationMapDocument>();
  const fewer = new Map<string, number>();
  const bySlug = new Map(documents.map((document) => [document.slug, document]));
  for (const document of documents) {
    if (!unread.has(document.slug)) continue;
    const notKnown = document.notKnown.filter((says) => !HOLDER_RELATIONS.has(says));
    if (notKnown.length === document.notKnown.length) continue;
    known.set(document.slug, { ...document, notKnown });
    if (notKnown.length > 0) continue;
    // A unit is in no count of its own; `above` ends a ring of units.
    const above = new Set<string>();
    let unit = document.unit ? document.unit.parent : document.home;
    while (unit !== null && !above.has(unit)) {
      above.add(unit);
      fewer.set(unit, (fewer.get(unit) ?? 0) + 1);
      unit = bySlug.get(unit)?.unit?.parent ?? null;
    }
  }
  if (known.size === 0) return documents;
  return documents.map((document) => {
    const shown = known.get(document.slug) ?? document;
    const less = fewer.get(document.slug);
    return less && shown.unit ? { ...shown, unit: { ...shown.unit, notKnown: Math.max(0, shown.unit.notKnown - less) } } : shown;
  });
}
