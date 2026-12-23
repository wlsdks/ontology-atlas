import { FileX } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** The file left the folder while words were typed over it: they are on screen still, to copy or to save as a new document. */
export function EditorGoneBar({ text, canSave, onSaveAsNew }: { text: string; canSave: boolean; onSaveAsNew: () => void }) {
  const t = useTranslations('vaultWidgets.editor');
  const { state, copy } = useCopyFeedback();
  return (
    <div
      data-testid="editor-gone"
      className="flex flex-none items-center gap-3 border-b border-[color:var(--color-divider)] bg-[color:var(--color-elevated)] px-4 py-2.5 text-body leading-body text-[color:var(--color-text-secondary)]"
    >
      <FileX size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-status-warning)]" />
      <p role="status" className="min-w-0 flex-1 break-keep">{t('gone.says')}</p>
      <Button type="button" size="sm" variant="outline" aria-live="polite" onClick={() => void copy(text)}>
        {t(state === 'copied' ? 'gone.copied' : state === 'failed' ? 'gone.copyFailed' : 'gone.copy')}
      </Button>
      <Button type="button" size="sm" variant="outline" disabled={!canSave} onClick={onSaveAsNew}>{t('gone.saveAsNew')}</Button>
    </div>
  );
}
