import { readTauriVaultText } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { nativeOrganizationJudgeWrite } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import type { OrganizationWriteJudge } from './organization-write-judge';

/** The crate's judge of organization documents, through the desktop bridge; without it every such write asks. */
export const NATIVE_ORGANIZATION_JUDGE: OrganizationWriteJudge = {
  text: (vaultRoot, relativePath) => readTauriVaultText(vaultRoot, relativePath),
  judge: (vaultRoot, relativePath, text) => nativeOrganizationJudgeWrite(vaultRoot, relativePath, text),
};
