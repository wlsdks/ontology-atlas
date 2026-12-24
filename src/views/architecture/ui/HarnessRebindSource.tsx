import { useTranslations } from 'use-intl';

import { topologyProjectNodeAddress } from '@/entities/project';
import { CodeFolderNote } from '@/features/project-source-binding';
import { buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import { folderNameOf } from '../lib/source-grant';
import { HarnessUnreadStage } from './HarnessUnreadStage';

/**
 * The app refused this ontology folder's connection record before reading a file: one it did not
 * write, or one whose folder is no longer the folder recorded. The project's panel on the map checks
 * the code and writes it again.
 */
export function HarnessRebindSource({ sourceRoot, projectSlug, code }: { sourceRoot: string; projectSlug: string; code: string }) {
  const t = useTranslations('harness');
  const name = folderNameOf(sourceRoot);
  return <HarnessUnreadStage
    reason="binding-refused"
    failureCode={code}
    folder={{ name, path: sourceRoot, testId: 'harness-rebind-path' }}
    body={t('rebindBody', { name })}
    note={<CodeFolderNote />}
    action={<Link {...topologyProjectNodeAddress(projectSlug)} className={buttonVariants({ variant: 'primary', size: 'lg' })}>
      {t('connectionOnMap')}
    </Link>}
  />;
}
