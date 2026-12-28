import { useMemo, type ComponentProps } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { OPENED_FROM_REVIEW, docsVaultAddress, type VaultDoc } from '@/entities/docs-vault';
import { useLocalVaultState } from '@/entities/vault-session';
import { DocsVaultViewer, useNoteReading } from '@/widgets/docs-vault';
import type { RecheckRow } from '../../model/recheck';

const addressOf = (slug: string, hash?: string) => docsVaultAddress({ slug, hash, via: OPENED_FROM_REVIEW });

/** The row's document, while the open folder holds it. */
export function useReviewedDocument({ docSlug }: RecheckRow): VaultDoc | null {
  const { manifest } = useLocalVaultState('manifest');
  return useMemo(() => manifest?.docs.find(({ slug }) => slug === docSlug) ?? null, [manifest, docSlug]);
}

/** A document whole, as its own page reads it; a link in it opens there, with the way back here. */
export function ReviewedDocument({ doc, ...rest }: { doc: VaultDoc } & Pick<ComponentProps<typeof DocsVaultViewer>, 'inset' | 'onBodyPainted'>) {
  const navigate = useNavigate();
  const { manifest } = useLocalVaultState('manifest');
  const { getDocContent, resolveImage } = useNoteReading();
  const slugs = useMemo(() => new Set(manifest?.docs.map(({ slug }) => slug)), [manifest]);
  return <DocsVaultViewer doc={doc} vaultSlugs={slugs} getDocContent={getDocContent} resolveImage={resolveImage} getDocAddress={addressOf} onNavigate={(slug) => void navigate(addressOf(slug))} {...rest} />;
}
