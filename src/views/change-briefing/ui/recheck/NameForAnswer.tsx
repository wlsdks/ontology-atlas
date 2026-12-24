import { useEffect, useRef } from 'react';

import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import { CommitNameFields, useCommitName } from '@/widgets/git-repository';

type CommitName = ReturnType<typeof useCommitName>;

/** The Git screen's name and email fields, under the answer whose commit needs them; `onNamed` gives that answer. */
export function NameForAnswer({ vaultPath, onNamed, onCancel }: { vaultPath: string; onNamed: () => void; onCancel: () => void }) {
  const name = useCommitName(vaultPath, null);
  // Until Git has said what stands there, the fields would call a name missing that is not.
  return name.identity === null ? null : <Fields name={name} onNamed={onNamed} onCancel={onCancel} />;
}

function Fields({ name, onNamed, onCancel }: { name: CommitName; onNamed: () => void; onCancel: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.querySelector<HTMLElement>('input')?.focus(), []);
  return <div ref={box} data-testid="recheck-name" className="mt-3">
    <CommitNameFields name={name} onCancel={() => {
      name.cancel();
      onCancel();
    }} onSet={() => {
      onNamed();
      lookAtGitAgain();
    }} />
  </div>;
}
