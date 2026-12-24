import { useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect, useEffectEvent, useRef } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { docsVaultAddress, documentDraftScope, documentsWithUnsavedText, isEditorHolding, strandedDocuments, subscribeEditorHolds } from '@/entities/docs-vault';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { useLocalVaultState } from '@/entities/vault-session';
import { folderPathOnDisk } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { useToast } from '@/shared/ui';

/**
 * Says once, when a folder opens, that documents still hold words the person wrote and never saved.
 * The app opens on the map, and only the document itself showed its draft, so after a quit nothing
 * said there was one. One whose file left the folder since is named too: its words are shown at its address.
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

  /** Answers the notice it shows and the document it names. */
  const say = useEffectEvent((opened: string) => {
    const waiting = new Set(documentsWithUnsavedText(opened));
    const held = manifest?.docs ?? [];
    const documents = [
      ...held.filter((doc) => waiting.has(doc.slug.normalize('NFC'))).map((doc) => ({ slug: doc.slug, name: resolveLocaleDisplayName(doc.frontmatter, locale, doc.title) })),
      ...strandedDocuments(documentDraftScope(opened), new Set(held.map((doc) => doc.slug.normalize('NFC')))).map(({ slug, title }) => ({ slug, name: title })),
    ];
    const [first, ...others] = documents;
    // The document itself shows its draft.
    const { slug, page } = router.latestLocation.search;
    if (!first || slug === first.slug || page === first.slug) return null;
    const { name } = first;
    const id = toast.show(
      others.length > 0 ? t('waitingSeveral', { name, count: others.length }) : t('waiting', { name }),
      'info',
      { label: t('waitingOpen'), onClick: () => void navigate(docsVaultAddress({ slug: first.slug })) },
    );
    return { id, slug: first.slug };
  });
  const withdraw = useEffectEvent((id: string) => toast.dismiss(id));
  useEffect(() => {
    if (folder === null || saidFor.current === folder) return;
    saidFor.current = folder;
    const said = say(folder);
    if (!said) return;
    // Any door may lead to the words, and on screen they no longer wait.
    const stop = subscribeEditorHolds(() => {
      if (!isEditorHolding(documentDraftScope(folder), said.slug)) return;
      stop();
      withdraw(said.id);
    });
    return stop;
  }, [folder]);
  return null;
}
