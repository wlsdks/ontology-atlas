/** With no folder loaded and this flag unrecorded, `VaultOpenGuideSheet` auto-opens once. localStorage because one prompt is enough. */
import { readGuideAutoStart } from '@/shared/lib/preferences/guide-auto-start';
import { readStoredTextOr, writeStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';

const VAULT_GUIDE_AUTO_OPENED_KEY = 'vault-open-guide:auto:v1';

export function readVaultGuideAutoOpened(
  key: string = VAULT_GUIDE_AUTO_OPENED_KEY,
): boolean {
  if (typeof window === 'undefined') return true;
  /* The global auto-display switch covers this sheet too; it lives in `shared/lib` so settings and the first-run card use the same preference. */
  if (!readGuideAutoStart()) return true;
  // Storage that refuses to answer counts as opened, so the sheet does not prompt on every launch.
  const saved = readStoredTextOr(key, '1');
  return saved === '1';
}

export function writeVaultGuideAutoOpened(
  key: string = VAULT_GUIDE_AUTO_OPENED_KEY,
): void {
  if (typeof window === 'undefined') return;
  writeStoredText(key, '1');
}
