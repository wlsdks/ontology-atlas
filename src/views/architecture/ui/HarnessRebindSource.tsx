import { useTranslations } from 'use-intl';

import { CodeFolderNote } from '@/features/project-source-binding';
import { buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import { folderNameOf } from '../lib/source-grant';
import { HarnessUnreadStage } from './HarnessUnreadStage';

/**
 * The app refused this ontology folder's connection record before reading a file: one it did not
 * write, or one whose folder is no longer the folder recorded. Projects measures and writes it again.
 */
export function HarnessRebindSource({ sourceRoot, code }: { sourceRoot: string; code: string }) {
  const t = useTranslations('harness');
  const connect = useTranslations('codeFolder');
  const name = folderNameOf(sourceRoot);
  return <HarnessUnreadStage
    reason="binding-refused"
    failureCode={code}
    folder={{ name, path: sourceRoot, testId: 'harness-rebind-path' }}
    body={t('rebindBody', { name })}
    note={<CodeFolderNote />}
    action={<Link to="/$locale/projects/" className={buttonVariants({ variant: 'primary', size: 'lg' })}>
      {connect('connect')}
    </Link>}
  />;
}
