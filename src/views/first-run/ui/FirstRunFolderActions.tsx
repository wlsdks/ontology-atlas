import type { RefObject } from 'react';
import { FolderOpen, FolderPlus } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** The Open step's two commands beside its list: Browse opens the picker, New goes to the New steps. */
export function FirstRunFolderActions({ busy, opening, onOpen, onNew, newRef }: {
  busy: boolean;
  /** A folder is opening: Browse says so. */
  opening: boolean;
  onOpen: () => void;
  onNew: () => void;
  /** Back from the New steps returns focus here. */
  newRef: RefObject<HTMLButtonElement | null>;
}) {
  const t = useTranslations('vaultSwitch.choose');
  const tFirstRun = useTranslations('firstRun');

  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2" aria-busy={busy} data-testid="first-run-folder-actions">
      <Button size="sm" className="atlas-touch-floor" variant="outline" onClick={onOpen} disabled={busy} data-testid="first-run-open">
        <FolderOpen size={ICON_SIZE.sm} aria-hidden />
        {opening ? tFirstRun('busy') : t('openAction')}
      </Button>
      <Button ref={newRef} size="sm" className="atlas-touch-floor" variant="outline" onClick={onNew} disabled={busy} data-testid="first-run-new-folder">
        <FolderPlus size={ICON_SIZE.sm} aria-hidden />
        {t('createAction')}
      </Button>
    </div>
  );
}
