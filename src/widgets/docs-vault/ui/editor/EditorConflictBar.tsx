import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/**
 * What stands besides the text on screen: a file that changed first, or texts of the person's own put
 * aside while another shows. Each stays until they come back to it or discard it by name.
 */
export function EditorConflictBar({ conflict, dirty, saving, aside, onShowFile, onSaveMine, onShowAside, onDiscardAside }: {
  conflict: boolean;
  dirty: boolean;
  saving: boolean;
  /** How many texts are put aside. */
  aside: number;
  onShowFile: () => void;
  onSaveMine: () => void;
  onShowAside: () => void;
  onDiscardAside: () => void;
}) {
  const t = useTranslations('vaultWidgets.editor');
  if (!conflict && aside === 0) return null;
  return (
    <div
      data-testid="editor-conflict"
      className="flex flex-none items-center gap-3 mx-4 mb-3 rounded-card bg-[color:var(--color-overlay-2)] px-4 py-2.5 text-body leading-body text-[color:var(--color-text-secondary)]"
    >
      <TriangleAlert size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-status-warning)]" />
      <p role="status" className="min-w-0 flex-1 break-keep">{conflict ? t('saveConflict') : dirty ? t('asideMore', { count: aside }) : t('conflictFileShown')}</p>
      {conflict ? (
        <>
          <Button type="button" size="sm" variant="outline" disabled={saving} onClick={onShowFile}>{t('conflictTakeFile')}</Button>
          <Button type="button" size="sm" variant="outline" disabled={saving || !dirty} onClick={onSaveMine}>{t('conflictKeepMine')}</Button>
          {aside > 0 ? <Button type="button" size="sm" variant="outline" disabled={saving} onClick={onShowAside}>{t('asideShow')}</Button> : null}
        </>
      ) : (
        <>
          <Button type="button" size="sm" variant="outline" disabled={saving} onClick={onShowAside}>{t(dirty ? 'asideShow' : 'conflictBackToMine')}</Button>
          <Button type="button" size="sm" variant="outline" disabled={saving} onClick={onDiscardAside}>{t('asideDiscard')}</Button>
        </>
      )}
    </div>
  );
}
