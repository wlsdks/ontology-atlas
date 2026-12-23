import { FolderX } from 'lucide-react';
import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { useLocalVaultActions, useLocalVaultState } from '@/entities/vault-session';
import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';
import { folderNameOnDisk } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { Button } from '@/shared/ui';
import { useSaidElsewhere } from '@/shared/ui/toast/toast';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/**
 * Stands under every screen while the open folder is not where it was. In the shell's column, not over
 * it, so it covers no control; it stays until the folder is back or another one is open. A write that
 * failed for the same reason brings no toast beside it, which would tell the person something else to do.
 */
export function FolderGoneNotice() {
  const t = useTranslations('featuresMisc.folderGone');
  const { folderGone, handle } = useLocalVaultState('folderGone', 'handle');
  const reason = useFailureLookup()('vault-path-missing');
  useSaidElsewhere(folderGone && handle ? (reason ?? null) : null);
  return (
    <div role="status">
      {folderGone && handle ? <Notice says={t('says', { folder: folderNameOnDisk(handle) })} /> : null}
    </div>
  );
}

function Notice({ says }: { says: string }) {
  const t = useTranslations('featuresMisc.folderGone');
  const { refresh, open } = useLocalVaultActions();
  const [looking, setLooking] = useState(false);
  const [looked, setLooked] = useState(false);
  const lookAgain = async () => {
    setLooking(true);
    try {
      await refresh();
      setLooked(true);
    } finally {
      setLooking(false);
    }
  };
  return (
    <div data-testid="folder-gone" className="flex flex-wrap items-center gap-x-3 gap-y-2 break-keep border-t border-[color:var(--color-amber-docs-a18)] bg-[color:var(--color-elevated)] px-4 py-2.5 text-body leading-body text-[color:var(--color-text-primary)]">
      <FolderX size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-status-warning)]" />
      <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {says}
        {looked ? <span className="text-[color:var(--color-text-secondary)]"> {t('stillGone')}</span> : null}
      </p>
      <span className="flex flex-none items-center gap-2">
        <Button size="sm" variant="outline" disabled={looking} onClick={() => void lookAgain()}>{t('lookAgain')}</Button>
        <Button size="sm" variant="ghost" onClick={() => void open()}>{t('openAnother')}</Button>
      </span>
    </div>
  );
}
