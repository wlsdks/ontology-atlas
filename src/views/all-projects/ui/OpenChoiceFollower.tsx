import { useEffect } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import { namesApart, useFollowOpenChoice, useFollowScreens, useOpenChoice } from '@/features/projects-folder';
import { useCommittedAddress } from '@/shared/lib/navigation/use-committed-address';
import { tellOpenProjectNames } from '@/shared/lib/projects-folder/open-project-names';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

/** Mounted once by the shell: every screen reads one choice. */
export function OpenChoiceFollower() {
  const { handle, status } = useLocalVaultState('handle', 'status');
  useFollowOpenChoice(status === 'loaded' && handle ? getTauriVaultRootPath(handle) ?? null : null);
  useFollowScreens(useCommittedAddress().pathname);
  const opened = useOpenChoice();
  useEffect(() => tellOpenProjectNames(namesApart(opened?.projects ?? [])), [opened]);
  return null;
}
