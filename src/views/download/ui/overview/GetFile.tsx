import { Download } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { filesFor, type ReleaseFiles, type SitePlatform } from '../../lib/release/release-files';
import type { NoFileReason } from '../../lib/release/visitor-platform';
import { useServedForMac } from '../files/served-for-mac';
import look from '../look.module.css';
import styles from './overview.module.css';

export interface GetFileProps {
  release: ReleaseFiles;
  thisComputer: SitePlatform | null;
  /** Why this device gets no file of its own, when it gets none. */
  noFile: NoFileReason | null;
}

/**
 * The visitor's own file. A Mac's downloads here; another system has terms to read first (an unsigned
 * beta, three Linux files), so its press leads to them on the download page.
 */
export function GetFile({ release, thisComputer, noFile, testId, isAlone = false }: GetFileProps & { testId: string; /** Only the press itself. */ isAlone?: boolean }) {
  const t = useTranslations('overview.end');
  const tFiles = useTranslations('download.files');
  const [file] = thisComputer ? filesFor(release, thisComputer) : [];
  const guessed = useServedForMac();
  const icon = <Download size={ICON_SIZE.lg} aria-hidden className="shrink-0" />;
  if (file?.platform === 'mac') {
    return (
      <div className={cn(styles.get, guessed, !isAlone && styles.inPage)}>
        <a href={file.downloadUrl} data-testid={`${testId}-file`} className={look.getButton}>
          {icon}
          {t('get')}
        </a>
        {isAlone ? null : <p>{t('free')}</p>}
      </div>
    );
  }
  return (
    <div className={cn(styles.get, !isAlone && styles.inPage)}>
      {noFile && !isAlone ? <p className={styles.noFile}>{tFiles(noFile)}</p> : null}
      {file ? (
        <Link to="/$locale/download/" hash={file.platform === 'linux' ? 'linux' : 'files'} data-testid={`${testId}-file`} className={look.getButton}>
          {icon}
          {file.platform === 'linux' ? tFiles('linux.choose') : tFiles('windows.get')}
        </Link>
      ) : null}
      {isAlone && file ? null : (
        <Link to="/$locale/download/" hash="files" data-testid={`${testId}-others`} className={cn(isAlone ? look.getButton : look.quietLink, !isAlone && styles.others)}>
          {tFiles('otherFiles')}
        </Link>
      )}
    </div>
  );
}
