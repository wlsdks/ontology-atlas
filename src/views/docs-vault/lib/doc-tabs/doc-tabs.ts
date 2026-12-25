import { readStoredJson, readStoredText, writeStoredJson, writeStoredText } from "@/shared/lib/preferences/preference-storage/browser-storage";
export interface DocTab {
  slug: string;
  title: string;
  lastActivatedAt: number;
}

export const DOC_TABS_MAX = 8;

const DOC_TABS_KEY_PREFIX = "docsVault:openTabs:";
const DOC_ACTIVE_TAB_KEY_PREFIX = "docsVault:activeTab:";

export function docTabsStorageKey(sourceKey: string): string {
  return `${DOC_TABS_KEY_PREFIX}${sourceKey}`;
}

export function activeDocTabStorageKey(sourceKey: string): string {
  return `${DOC_ACTIVE_TAB_KEY_PREFIX}${sourceKey}`;
}

function isDocTab(value: unknown): value is DocTab {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.slug === "string" &&
    typeof v.title === "string" &&
    typeof v.lastActivatedAt === "number"
  );
}

export function readStoredDocTabs(sourceKey: string): DocTab[] {
  if (typeof window === "undefined") return [];
  const parsed = readStoredJson(docTabsStorageKey(sourceKey));
  return Array.isArray(parsed) ? parsed.filter(isDocTab) : [];
}

export function storeDocTabs(sourceKey: string, tabs: DocTab[]): void {
  if (typeof window === "undefined") return;
  writeStoredJson(docTabsStorageKey(sourceKey), tabs);
}

export function readStoredActiveDocSlug(sourceKey: string): string | null {
  if (typeof window === "undefined") return null;
  const slug = readStoredText(activeDocTabStorageKey(sourceKey));
  return slug && slug.trim() ? slug : null;
}

export function storeActiveDocSlug(sourceKey: string, slug: string): void {
  if (typeof window === "undefined") return;
  writeStoredText(activeDocTabStorageKey(sourceKey), slug);
}

export function pruneMissingDocTabs(
  tabs: DocTab[],
  validSlugs: ReadonlySet<string>,
): DocTab[] {
  const next = tabs.filter((tab) => validSlugs.has(tab.slug));
  return next.length === tabs.length ? tabs : next;
}

export function resolveRestoredActiveDocSlug({
  tabs,
  validSlugs,
  querySlug,
  storedActiveSlug = null,
}: {
  tabs: readonly DocTab[];
  validSlugs: ReadonlySet<string>;
  querySlug: string | null;
  storedActiveSlug?: string | null;
}): string | null {
  if (querySlug) return null;
  if (storedActiveSlug && validSlugs.has(storedActiveSlug)) {
    return storedActiveSlug;
  }
  let latest: DocTab | null = null;
  for (const tab of tabs) {
    if (!validSlugs.has(tab.slug)) continue;
    if (!latest || tab.lastActivatedAt > latest.lastActivatedAt) latest = tab;
  }
  return latest?.slug ?? null;
}

function evictLru(tabs: DocTab[], max: number): DocTab[] {
  if (tabs.length <= max) return tabs;
  const next = tabs.slice();
  while (next.length > max) {
    let oldestIndex = 0;
    for (let i = 1; i < next.length; i += 1) {
      if (next[i].lastActivatedAt < next[oldestIndex].lastActivatedAt) {
        oldestIndex = i;
      }
    }
    next.splice(oldestIndex, 1);
  }
  return next;
}

export function openOrActivateDocTab(
  tabs: DocTab[],
  next: { slug: string; title: string },
  now: number = Date.now(),
): DocTab[] {
  const index = tabs.findIndex((tab) => tab.slug === next.slug);
  if (index >= 0) {
    const updated = tabs.slice();
    updated[index] = { ...updated[index], title: next.title, lastActivatedAt: now };
    return updated;
  }
  const added = [...tabs, { slug: next.slug, title: next.title, lastActivatedAt: now }];
  return evictLru(added, DOC_TABS_MAX);
}

export interface CloseDocTabResult {
  tabs: DocTab[];
  nextActiveSlug: string | null;
}

export function closeDocTab(
  tabs: DocTab[],
  slug: string,
  activeSlug: string | null,
): CloseDocTabResult {
  const index = tabs.findIndex((tab) => tab.slug === slug);
  // A document shown beside the set, its file gone, closes to the set's last.
  if (index === -1) return { tabs, nextActiveSlug: activeSlug === slug ? tabs.at(-1)?.slug ?? null : activeSlug };

  const nextTabs = [...tabs.slice(0, index), ...tabs.slice(index + 1)];

  if (activeSlug !== slug) {
    return { tabs: nextTabs, nextActiveSlug: activeSlug };
  }
  if (nextTabs.length === 0) {
    return { tabs: nextTabs, nextActiveSlug: null };
  }
  const leftNeighbor = index > 0 ? tabs[index - 1] : null;
  const rightNeighbor = index < tabs.length - 1 ? tabs[index + 1] : null;
  const neighbor = leftNeighbor ?? rightNeighbor;
  return { tabs: nextTabs, nextActiveSlug: neighbor?.slug ?? null };
}

/** Where a folder's open tabs and active tab are kept between visits to the screen. */
export interface DocTabStore {
  readTabs: (sourceKey: string) => DocTab[];
  writeTabs: (sourceKey: string, tabs: DocTab[]) => void;
  readActive: (sourceKey: string) => string | null;
  writeActive: (sourceKey: string, slug: string) => void;
}

export const STORED_DOC_TABS: DocTabStore = {
  readTabs: readStoredDocTabs,
  writeTabs: storeDocTabs,
  readActive: readStoredActiveDocSlug,
  writeActive: storeActiveDocSlug,
};

/** Tabs held for as long as the screen lives: the read-only example keeps nothing on the computer. */
export function memoryDocTabs(): DocTabStore {
  const tabs = new Map<string, DocTab[]>();
  const active = new Map<string, string>();
  return {
    readTabs: (sourceKey) => tabs.get(sourceKey) ?? [],
    writeTabs: (sourceKey, next) => void tabs.set(sourceKey, next),
    readActive: (sourceKey) => active.get(sourceKey) ?? null,
    writeActive: (sourceKey, slug) => void active.set(sourceKey, slug),
  };
}
