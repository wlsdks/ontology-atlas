import { organizationErrorCode } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** The key under `organization.errors` for why a ruling, or its Undo, was not written. */
export function rulingFailure(error: unknown): 'fileChanged' | 'changedSince' | 'notUtf8' | 'failed' | 'refused' {
  const code = organizationErrorCode(error);
  if (code === null) return 'failed';
  if (code === 'organization-file-changed') return 'fileChanged';
  if (code === 'organization-hand-changed-since') return 'changedSince';
  return code === 'organization-not-utf8' ? 'notUtf8' : 'refused';
}
