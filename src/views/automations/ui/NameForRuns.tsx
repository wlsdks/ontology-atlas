import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { CommitNameFields, useCommitName } from '@/widgets/git-repository';

/** The Git screen's name and email fields, under a run or an undo Git held back, for as long as the folder has none. */
export function NameForRuns({ onNamed }: { onNamed?: () => void }) {
  const { handle } = useLocalVaultState('handle');
  const vaultPath = handle ? getTauriVaultRootPath(handle) : null;
  return vaultPath ? <Fields vaultPath={vaultPath} onNamed={onNamed} /> : null;
}

function Fields({ vaultPath, onNamed }: { vaultPath: string; onNamed?: () => void }) {
  const t = useTranslations('atlasGit');
  const name = useCommitName(vaultPath, null);
  const [isSet, setIsSet] = useState(false);
  const standing = useRef<HTMLParagraphElement>(null);
  useEffect(() => standing.current?.focus(), [isSet]);
  if (name.isMissing) return <div className="mt-3">
    <CommitNameFields name={name} onCancel={name.cancel} onSet={() => {
      setIsSet(true);
      lookAtGitAgain();
      onNamed?.();
    }} />
  </div>;
  if (!isSet || onNamed) return null;
  // The fields went with the press, so the keyboard stands on what it did.
  return <p ref={standing} role="status" tabIndex={-1} data-testid="automations-name-set" className="mt-2 break-words text-body text-[color:var(--color-text-secondary)] focus:outline-hidden">
    {t('identity.line', { name: name.identity?.name ?? '', email: name.identity?.email ?? '' })}
  </p>;
}
