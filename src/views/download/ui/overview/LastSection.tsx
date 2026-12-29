import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { Link } from '@/shared/ui/routing/link';
import { OwnFile, type OwnFileProps } from '../files/OwnFile';
import styles from './overview.module.css';
import { HEADING_CLASS, SENTENCE_LINK_CLASS, useSentenceGap } from './text-class';

const TITLE_ID = 'overview-closing-title';

/** The page's end: the file once more, whose terms stand under the first one, and what Atlas sends and adds by itself. */
export function LastSection({ release, thisComputer, noFile }: Pick<OwnFileProps, 'release' | 'thisComputer' | 'noFile'>) {
  const t = useTranslations('overview.end');
  const gap = useSentenceGap();
  return (
    <section aria-labelledby={TITLE_ID} data-testid="overview-closing" className={styles.last}>
      <h2 id={TITLE_ID} className={cn(HEADING_CLASS, 'mb-7')}>
        {t('head')}
      </h2>
      <OwnFile release={release} thisComputer={thisComputer} noFile={noFile} testId="overview-closing" />
      <p id="leaves" data-testid="overview-leaves" className="mx-auto mt-6 max-w-[42rem] scroll-mt-32 break-keep text-body-lg leading-body-lg text-[color:var(--color-text-tertiary)] [text-wrap:balance]">
        {t('honest')}
        {gap}
        <Link to="/$locale/guide/$segment/" params={{ segment: 'trust' }} data-testid="overview-leaves-guide" className={SENTENCE_LINK_CLASS}>
          {t('more')}
        </Link>
      </p>
    </section>
  );
}
