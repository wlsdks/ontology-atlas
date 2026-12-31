import { Download } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { filesFor, type ReleaseFiles, type SitePlatform } from '../../lib/release/release-files';
import type { NoFileReason } from '../../lib/release/visitor-platform';
import { formatAssetSize } from '../../lib/release/release-state';
import look from '../look.module.css';
import { SendToComputer } from '../phone/SendToComputer';
import styles from './own-file.module.css';
import { useServedForMac } from './served-for-mac';

export interface OwnFileProps {
  release: ReleaseFiles;
  thisComputer: SitePlatform | null;
  /** Why this device gets no file of its own, when it gets none. */
  noFile: NoFileReason | null;
  /** Names the two links for the tests: `<testId>-file` and `<testId>-others`. */
  testId: string;
  /** The element that says what the file needs, for a screen reader. */
  needsId: string;
  /** Only the press itself, without the way to the other files. */
  isAlone?: boolean;
}

/**
 * The download page's one press: the visitor's own file, and under it the way to every other one. On
 * Linux a browser names no distribution, so the press leads to the three files instead of guessing one.
 * A phone or tablet, which runs none of them, sends the page to a computer.
 */
export function OwnFile({ release, thisComputer, noFile, testId, needsId, isAlone = false }: OwnFileProps) {
  const t = useTranslations('download.files');
  const [file] = thisComputer ? filesFor(release, thisComputer) : [];
  const guessed = useServedForMac();
  const icon = <Download size={ICON_SIZE.lg} aria-hidden className="shrink-0" />;
  return (
    <div className={styles.own}>
      {noFile ? <p data-testid={`${testId}-none`}>{t(noFile)}</p> : null}
      {noFile === 'handheld' ? <SendToComputer testId={`${testId}-send`} /> : null}
      {file?.platform === 'linux' ? (
        <a href="#linux" data-testid={`${testId}-file`} className={look.getButton}>
          {icon}
          {t('linux.choose')}
        </a>
      ) : null}
      {file && file.platform !== 'linux' ? (
        <a href={file.downloadUrl} data-testid={`${testId}-file`} aria-describedby={needsId} className={cn(look.getButton, guessed)}>
          {icon}
          {t(`${file.platform}.get`)}
          <small>{formatAssetSize(file.sizeBytes)}</small>
        </a>
      ) : null}
      {isAlone ? null : (
        <a href="#files" data-testid={`${testId}-others`} className={look.quietLink}>
          {t('otherFiles')}
        </a>
      )}
    </div>
  );
}
