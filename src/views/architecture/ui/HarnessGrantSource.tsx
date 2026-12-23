import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { FolderCode } from 'lucide-react';

import { pickTauriSourceDirectory } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';
import { Button } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { folderNameOf, pickedAnotherFolder } from '../lib/source-grant';
import { HarnessAnotherFolder, type HarnessConnection } from './HarnessAnotherFolder';
import { HarnessUnreadStage } from './HarnessUnreadStage';

/**
 * The connected code folder is one this app may not read yet (a copied or moved ontology folder
 * keeps its binding, not the app's grant). Choosing that folder in the picker grants the read, and
 * the page reads it again; a pick of another folder says which one this ontology folder reads, and
 * either that folder or any other can be connected here instead.
 */
export function HarnessGrantSource({ sourceRoot, connection, lastPick, newerGrants, onPicked }: {
  sourceRoot: string;
  connection: HarnessConnection;
  /** The folder the last pick answered, kept by the page across the read it starts. */
  lastPick: string | null;
  /** A newer Atlas wrote the list this folder may be in, so choosing it holds until Atlas quits. */
  newerGrants: boolean;
  onPicked: (path: string) => void;
}) {
  const t = useTranslations('harness');
  const connect = useTranslations('codeFolder');
  const [choosing, setChoosing] = useState(false);
  const [pickFailed, setPickFailed] = useState(false);
  const name = folderNameOf(sourceRoot);

  async function choose() {
    setChoosing(true);
    setPickFailed(false);
    try {
      const picked = await pickTauriSourceDirectory(connect('pickerTitle'));
      if (picked) onPicked(picked);
    } catch {
      setPickFailed(true);
    } finally {
      setChoosing(false);
    }
  }

  const note = pickFailed
    ? <span role="alert" data-testid="harness-grant-error" className="text-[color:var(--color-danger-text)]">{t('grantFailed')}</span>
    : lastPick !== null && pickedAnotherFolder(lastPick, sourceRoot)
      ? <span role="status" data-testid="harness-grant-other" className="min-w-0 [overflow-wrap:anywhere]">
          {t('grantOtherFolder', { picked: lastPick, path: sourceRoot })}{' '}
          <HarnessAnotherFolder connection={connection} rootPath={lastPick} className={controlClass({ shape: 'link', tone: 'accent', hoverInk: 'strong' })}>
            {t('grantConnectOther', { name: folderNameOf(lastPick) })}
          </HarnessAnotherFolder>
        </span>
      : undefined;

  return <HarnessUnreadStage
    reason="not-granted"
    folder={{ name, path: sourceRoot, testId: 'harness-grant-path' }}
    body={t(newerGrants ? 'grantBodyNewer' : 'grantBody', { name })}
    note={note}
    action={<Button variant="primary" size="lg" busy={choosing}
      data-testid="harness-grant-pick" onClick={() => void choose()}>
      <FolderCode size={ICON_SIZE.lg} aria-hidden />
      {t('grantAction', { name })}
    </Button>}
    link={<HarnessAnotherFolder connection={connection}>{connect('chooseOther')}</HarnessAnotherFolder>}
  />;
}
