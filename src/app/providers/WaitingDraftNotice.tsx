import { useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect, useEffectEvent, useRef } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { docsVaultAddress, documentsWithUnsavedText } from '@/entities/docs-vault';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { useLocalVaultState } from '@/entities/vault-session';
import { folderPathOnDisk } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { useToast } from '@/shared/ui';

/**
 * Says once, when a folder opens, that documents still hold words the person wrote and never saved.
 * The app opens on the map, and only the document itself showed its draft, so after a quit nothing
 * said there was one.
 */
export function WaitingDraftNotice() {
  const t = useTranslations('leaveQuestion');
  const locale = useLocale();
  const { handle, manifest, status } = useLocalVaultState('handle', 'manifest', 'status');
  const navigate = useNavigate({ from: '/$locale' });
  const router = useRouter();
  const toast = useToast();
  const folder = handle && manifest && status === 'loaded' ? folderPathOnDisk(handle) : null;
  const saidFor = useRef<string | null>(null);

  const say = useEffectEvent((opened: string) => {
    const waiting = new Set(documentsWithUnsavedText(opened));
    const documents = (manifest?.docs ?? []).filter((doc) => waiting.has(doc.slug.normalize('NFC')));
    const [first, ...others] = documents;
    // The document itself shows its draft.
    if (!first || router.latestLocation.search.slug === first.slug) return;
    const name = resolveLocaleDisplayName(first.frontmatter, locale, first.title);
    toast.show(
      others.length > 0 ? t('waitingSeveral', { name, count: others.length }) : t('waiting', { name }),
      'info',
      { label: t('waitingOpen'), onClick: () => void navigate(docsVaultAddress({ slug: first.slug })) },
    );
  });
  useEffect(() => {
    if (folder === null || saidFor.current === folder) return;
    saidFor.current = folder;
    say(folder);
  }, [folder]);
  return null;
}
