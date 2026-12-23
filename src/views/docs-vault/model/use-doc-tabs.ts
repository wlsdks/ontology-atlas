import { useEffect, useMemo, useState } from 'react';
import { useLocale } from 'use-intl';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { useOpenDocTabs } from '../lib/doc-tabs/use-open-doc-tabs';
import type { useDocsVaultAddress } from './use-docs-vault-url';
import type { useDocsVaultFolder } from './use-docs-vault-folder';
import type { useVaultManifest } from './use-vault-manifest';

export function useDocTabs({
  address,
  vault,
  src,
}: {
  address: ReturnType<typeof useDocsVaultAddress>;
  vault: ReturnType<typeof useVaultManifest>;
  src: ReturnType<typeof useDocsVaultFolder>;
}) {
  const { writeAddress } = address;
  const { vaultSlugs, scopedDocSlugs, listsSettled, normalizedQuerySlug, selectedSlug, docsBySlug } = vault;
  const { recentKey, stored } = src;
  const locale = useLocale();
  const {
    tabs: storedTabs,
    hydrated: tabsRead,
    restoredActiveSlug,
    rememberActiveSlug,
    openTab: openDocTab,
    closeTab: closeDocTabInWorkingSet,
  } = useOpenDocTabs({
    sourceKey: recentKey,
    validSlugs: vaultSlugs,
    visibleSlugs: scopedDocSlugs,
    stored,
  });
  // The name in the language read now; the stored one was written in the language of its last visit.
  const openDocTabs = useMemo(
    () => storedTabs.map((tab) => {
      const doc = docsBySlug.get(tab.slug);
      return doc ? { ...tab, title: resolveLocaleDisplayName(doc.frontmatter, locale, doc.title) } : tab;
    }),
    [storedTabs, docsBySlug, locale],
  );
  // Which tabs belong to this reader is known only once the lists are.
  const openDocTabsHydrated = tabsRead && listsSettled;
  // Restore the last active tab once per vault, only after hydration, so the default README
  // does not open first and overwrite `lastActivatedAt`. The restore is settled once the address
  // names a document, the restored one or one named before it, or once there is none to restore.
  const [restoredDocTabsSourceKey, setRestoredDocTabsSourceKey] =
    useState<string | null>(null);
  const restoring = openDocTabsHydrated && restoredDocTabsSourceKey !== recentKey;
  if (restoring && (normalizedQuerySlug || !restoredActiveSlug)) {
    setRestoredDocTabsSourceKey(recentKey);
  }
  const pendingRestoredActiveSlug =
    restoring && !normalizedQuerySlug ? restoredActiveSlug : null;
  useEffect(() => {
    if (pendingRestoredActiveSlug) writeAddress({ slug: pendingRestoredActiveSlug });
  }, [pendingRestoredActiveSlug, writeAddress]);
  useEffect(() => {
    if (!openDocTabsHydrated || !selectedSlug) return;
    if (!scopedDocSlugs.has(selectedSlug)) return;
    const doc = docsBySlug.get(selectedSlug);
    if (!doc) return;
    openDocTab(selectedSlug, resolveLocaleDisplayName(doc.frontmatter, locale, doc.title));
  }, [
    selectedSlug,
    scopedDocSlugs,
    docsBySlug,
    locale,
    openDocTab,
    openDocTabsHydrated,
  ]);
  return {
    openDocTabs,
    openDocTabsHydrated,
    rememberActiveSlug,
    closeDocTabInWorkingSet,
    pendingRestoredActiveSlug,
  };
}
