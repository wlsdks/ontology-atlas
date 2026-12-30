import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { oldestSystem } from '../../lib/release/release-facts';
import { filesFor } from '../../lib/release/release-files';
import type { OwnFileProps } from './OwnFile';
import { useServedForMac } from './served-for-mac';
import { SENTENCE_LINKS } from './way-in-links';
import styles from '../opening/opening.module.css';

/** Under a first screen's button, what a person must know before pressing it. */
export function Terms({ id, release, thisComputer }: { id: string } & Pick<OwnFileProps, 'release' | 'thisComputer'>) {
  const t = useTranslations('download.files');
  const [file] = thisComputer ? filesFor(release, thisComputer) : [];
  const guessed = useServedForMac();
  return (
    <p id={id} data-testid={id} className={styles.terms}>
      {release.published ? t('free') : t.rich('missingEarlier', SENTENCE_LINKS)}
      {file ? <span className={cn('block', guessed)}>{t(`needs.${file.platform}`, { min: oldestSystem(file.platform) })}</span> : null}
    </p>
  );
}
