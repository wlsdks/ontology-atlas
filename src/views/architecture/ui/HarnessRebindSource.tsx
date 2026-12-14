import { useTranslations } from 'use-intl';

import { buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { cn } from '@/shared/lib/cn';

import { folderNameOf } from '../lib/source-grant';
import { HarnessConnectNote, HarnessUnreadStage } from './HarnessUnreadStage';

/**
 * The app refused this ontology folder's connection record before reading a file: one it did not
 * write, or one whose folder is no longer the folder recorded. Projects measures and writes it again.
 */
export function HarnessRebindSource({ sourceRoot, code }: { sourceRoot: string; code: string }) {
  const t = useTranslations('harness');
  const name = folderNameOf(sourceRoot);
  return <HarnessUnreadStage
    reason="binding-refused"
    failureCode={code}
    folder={{ name, path: sourceRoot, testId: 'harness-rebind-path' }}
    body={t('rebindBody', { name })}
    note={<HarnessConnectNote />}
    action={<Link to="/$locale/projects/" className={cn(buttonVariants({ variant: 'primary', size: 'lg' }), 'atlas-touch-floor atlas-touch-floor-wide')}>
      {t('connectSourceAction')}
    </Link>}
  />;
}
