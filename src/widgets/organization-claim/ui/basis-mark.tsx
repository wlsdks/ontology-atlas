import { Eye, FileText, MessageSquare } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { Basis } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

export type BasisName = Basis;

/** The three marks of how something is known: a page for written, a speech mark for said, an eye for seen. */
export const BASIS_ICON = { written: FileText, said: MessageSquare, seen: Eye } as const;

/** A claim's basis as its mark, named for assistive technology. */
export function BasisMark({ basis, size = 14 }: { basis: Basis; size?: number }) {
  const t = useTranslations('organization');
  const Icon = BASIS_ICON[basis];
  return (
    <span role="img" aria-label={t(basis)} title={t(basis)} data-basis={basis} className="inline-flex flex-none text-[color:var(--color-text-tertiary)]">
      <Icon size={size} strokeWidth={1.75} aria-hidden />
    </span>
  );
}
