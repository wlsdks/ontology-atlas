import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  closeDocTab,
  memoryDocTabs,
  openOrActivateDocTab,
  pruneMissingDocTabs,
  resolveRestoredActiveDocSlug,
  STORED_DOC_TABS,
  type DocTab,
} from "./doc-tabs";

export interface UseOpenDocTabsArgs {
  sourceKey: string;
  validSlugs: ReadonlySet<string>;
  visibleSlugs?: ReadonlySet<string>;
  /** False for the read-only example: its tabs live in this screen only. */
  stored: boolean;
}

export interface UseOpenDocTabsResult {
  tabs: DocTab[];
  hydrated: boolean;
  restoredActiveSlug: string | null;
  rememberActiveSlug: (slug: string) => void;
  openTab: (slug: string, title: string) => void;
  closeTab: (slug: string, activeSlug: string | null) => string | null;
}

export function useOpenDocTabs({
  sourceKey,
  validSlugs,
  visibleSlugs,
  stored,
}: UseOpenDocTabsArgs): UseOpenDocTabsResult {
  const store = useMemo(() => (stored ? STORED_DOC_TABS : memoryDocTabs()), [stored]);
  const [tabs, setTabs] = useState<DocTab[]>([]);
  const [hydratedSourceKey, setHydratedSourceKey] = useState<string | null>(null);
  const [hydratedStore, setHydratedStore] = useState(store);
  const [storedActive, setStoredActive] = useState<{
    sourceKey: string;
    slug: string | null;
  } | null>(null);
  const sourceKeyRef = useRef(sourceKey);

  // Replace the tab set wholesale on a vault change, during render, so tabs never leak between vaults.
  if (hydratedSourceKey !== sourceKey || hydratedStore !== store) {
    setHydratedSourceKey(sourceKey);
    setHydratedStore(store);
    setTabs(store.readTabs(sourceKey));
    setStoredActive({ sourceKey, slug: store.readActive(sourceKey) });
  }
  useEffect(() => {
    sourceKeyRef.current = sourceKey;
  }, [sourceKey]);

  // Guarded so an empty `validSlugs` while loading does not clear everything. Pruned from the
  // store, which the tabs always mirror, and written back before they show it.
  useEffect(() => {
    if (validSlugs.size === 0) return;
    const key = sourceKeyRef.current;
    const kept = store.readTabs(key);
    const next = pruneMissingDocTabs(kept, validSlugs);
    if (next === kept) return;
    store.writeTabs(key, next);
    setTabs(next);
  }, [validSlugs, store]);

  // Merge from storage, never from state: before hydration `previous` is empty, and right after a
  // vault switch it holds the previous vault's tabs.
  const openTab = useCallback((slug: string, title: string) => {
    setTabs(() => {
      const key = sourceKeyRef.current;
      const next = openOrActivateDocTab(store.readTabs(key), { slug, title });
      store.writeTabs(key, next);
      return next;
    });
  }, [store]);

  // Returns synchronously so the caller can `handleSelect` in the same handler; reads storage
  // like `openTab`, so the callback stays stable.
  const closeTab = useCallback(
    (slug: string, activeSlug: string | null): string | null => {
      const key = sourceKeyRef.current;
      const storedTabs = store.readTabs(key);
      const result = closeDocTab(storedTabs, slug, activeSlug);
      const visibleTabs = visibleSlugs
        ? storedTabs.filter((tab) => visibleSlugs.has(tab.slug))
        : storedTabs;
      const visibleResult = closeDocTab(visibleTabs, slug, activeSlug);
      setTabs(result.tabs);
      store.writeTabs(key, result.tabs);
      return visibleResult.nextActiveSlug;
    },
    [visibleSlugs, store],
  );

  const rememberActiveSlug = useCallback((slug: string) => {
    const key = sourceKeyRef.current;
    store.writeActive(key, slug);
    setStoredActive({ sourceKey: key, slug });
  }, [store]);

  const hydrated = hydratedSourceKey === sourceKey;
  const visibleTabs = visibleSlugs
    ? tabs.filter((tab) => visibleSlugs.has(tab.slug))
    : tabs;
  const restoredActiveSlug = hydrated
    ? resolveRestoredActiveDocSlug({
        tabs: visibleTabs,
        validSlugs: visibleSlugs ?? validSlugs,
        querySlug: null,
        storedActiveSlug:
          storedActive?.sourceKey === sourceKey ? storedActive.slug : null,
      })
    : null;

  return {
    tabs: visibleTabs,
    hydrated,
    restoredActiveSlug,
    rememberActiveSlug,
    openTab,
    closeTab,
  };
}
