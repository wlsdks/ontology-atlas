import type { DomainOpenLines } from "@/shared/contract/vault";

/** Names a domain's lines in the page's memory; those without a domain have a name no slug can be. */
export const domainKey = ({ domain }: DomainOpenLines): string => domain?.slug ?? "";

/**
 * The domains the column shows: from the one chosen on, in the list's order, until `reach` lines
 * stand; the last is cut there. `hasMore` when lines wait under it. O(domains + reach).
 */
export function columnFrom(domains: readonly DomainOpenLines[], root: string, reach: number): { shown: DomainOpenLines[]; hasMore: boolean } {
  const shown: DomainOpenLines[] = [];
  let left = reach;
  for (const group of domains.slice(Math.max(0, domains.findIndex((one) => domainKey(one) === root)))) {
    if (left <= 0) return { shown, hasMore: true };
    if (group.lines.length > left) return { shown: [...shown, { ...group, lines: group.lines.slice(0, left) }], hasMore: true };
    shown.push(group);
    left -= group.lines.length;
  }
  return { shown, hasMore: false };
}
