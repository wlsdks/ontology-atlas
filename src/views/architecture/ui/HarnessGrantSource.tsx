import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { FolderCode } from 'lucide-react';

import { pickTauriSourceDirectory } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';
import { Button, PREVIEW_STAGE_LINK_CLASS } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { folderNameOf, pickedAnotherFolder } from '../lib/source-grant';
import { HarnessUnreadStage } from './HarnessUnreadStage';

/**
 * The connected code folder is one this app may not read yet (a copied or moved ontology folder
 * keeps its binding, not the app's grant). Choosing that folder in the picker grants the read, and
 * the page reads it again; a pick of another folder says which one this ontology folder reads.
 */
export function HarnessGrantSource({ sourceRoot, lastPick, onPicked }: {
  sourceRoot: string;
  /** The folder the last pick answered, kept by the page across the read it starts. */
  lastPick: string | null;
  onPicked: (path: string) => void;
}) {
  const t = useTranslations('harness');
  const [choosing, setChoosing] = useState(false);
  const [pickFailed, setPickFailed] = useState(false);
  const name = folderNameOf(sourceRoot);

  async function choose() {
    setChoosing(true);
    setPickFailed(false);
    try {
      const picked = await pickTauriSourceDirectory(t('connectPickerTitle'));
      if (picked) onPicked(picked);
    } catch {
      setPickFailed(true);
    } finally {
      setChoosing(false);
    }
  }

  const note = pickFailed
    ? <span role="alert" data-testid="harness-grant-error" className="text-[color:var(--color-danger-text)]">{t('grantFailed')}</span>
    : pickedAnotherFolder(lastPick, sourceRoot)
      ? <span role="status" data-testid="harness-grant-other" className="break-words">
          {t('grantOtherFolder', { picked: lastPick ?? '', path: sourceRoot })}{' '}
          <Link to="/$locale/projects/" className={controlClass({ shape: 'link', tone: 'accent', hoverInk: 'strong' })}>{t('connectSourceAction')}</Link>
        </span>
      : undefined;

  return <HarnessUnreadStage
    reason="not-granted"
    folder={{ name, path: sourceRoot, testId: 'harness-grant-path' }}
    body={t('grantBody', { name })}
    note={note}
    action={<Button variant="primary" size="lg" className="atlas-touch-floor atlas-touch-floor-wide" disabled={choosing}
      data-testid="harness-grant-pick" onClick={() => void choose()}>
      <FolderCode size={ICON_SIZE.lg} aria-hidden />
      {t('grantAction', { name })}
    </Button>}
    link={<Link to="/$locale/projects/" className={PREVIEW_STAGE_LINK_CLASS}>{t('connectOtherFolder')}</Link>}
  />;
}
