import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { Link } from '@/shared/ui/routing/link';
import type { SitePlatform } from '../../lib/release/release-files';
import { oldestSystem } from '../../lib/release/release-facts';
import { OwnFile, type OwnFileProps } from '../files/OwnFile';
import { useServedForMac } from '../files/served-for-mac';
import { SENTENCE_LINKS } from '../files/way-in-links';
import styles from './overview.module.css';
import { HEADING_CLASS, SENTENCE_LINK_CLASS, useSentenceGap } from './text-class';

const TITLE_ID = 'overview-closing-title';
const NEEDS_ID = 'overview-needs';

/** The page's end: what leaves the computer, then the file once more and what a task needs. */
export function LastSection({ release, thisComputer, noFile, file }: Pick<OwnFileProps, 'release' | 'thisComputer' | 'noFile'> & { file: SitePlatform | null }) {
  const t = useTranslations('overview.end');
  const guessed = useServedForMac();
  const gap = useSentenceGap();
  const tFiles = useTranslations('download.files');
  return (
    <section aria-labelledby={TITLE_ID} data-testid="overview-closing" className={styles.last}>
      <p id="leaves" data-testid="overview-leaves" className="mx-auto max-w-[42rem] scroll-mt-32 break-keep text-title leading-[1.75rem] text-[color:var(--color-text-secondary)] [text-wrap:balance]">
        {t('honest')}
        {gap}
        <Link to="/$locale/guide/$segment/" params={{ segment: 'trust' }} data-testid="overview-leaves-guide" className={SENTENCE_LINK_CLASS}>
          {t('more')}
        </Link>
      </p>
      <h2 id={TITLE_ID} className={cn(HEADING_CLASS, styles.lastHead)}>
        {t('head')}
      </h2>
      <OwnFile release={release} thisComputer={thisComputer} noFile={noFile} testId="overview-closing" needsId={NEEDS_ID} />
      <p id={NEEDS_ID} data-testid="overview-needs" className="mx-auto mt-4 max-w-[42rem] break-keep text-title leading-title text-[color:var(--color-text-tertiary)] [text-wrap:balance]">
        {release.published ? tFiles('free') : tFiles.rich('missingEarlier', SENTENCE_LINKS)}
        {file ? <span className={cn('block', guessed)}>{tFiles(`needs.${file}`, { min: oldestSystem(file) })}</span> : null}
      </p>
    </section>
  );
}
