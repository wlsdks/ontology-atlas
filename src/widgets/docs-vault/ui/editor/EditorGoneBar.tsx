import { FileX } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** The file left the folder while words were typed over it: they are on screen still, and `EditorBar` holds what can be done with them. */
export function EditorGoneBar() {
  const t = useTranslations('vaultWidgets.editor');
  return (
    <div
      data-testid="editor-gone"
      className="flex flex-none items-center gap-3 border-b border-[color:var(--color-divider)] bg-[color:var(--color-elevated)] px-4 py-2.5 text-body leading-body text-[color:var(--color-text-secondary)]"
    >
      <FileX size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-status-warning)]" />
      <p role="status" className="min-w-0 flex-1 break-keep">{t('gone.says')}</p>
    </div>
  );
}
