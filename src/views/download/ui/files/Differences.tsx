import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import type { SitePlatform } from '../../lib/release/release-files';
import { BODY_CLASS, HEADING_CLASS } from './text-class';
import { SENTENCE_LINKS } from './way-in-links';

const TITLE_ID = 'download-differs-title';

/**
 * What is not the same on every system, and the devices with no app. The steps above tell how one
 * system's file is installed (`told`); here each other system's line begins with its own.
 */
export function Differences({ told }: { told: SitePlatform | null }) {
  const t = useTranslations('download.files.differs');
  const tNext = useTranslations('download.files.next');
  /** Japanese and Chinese set no space between sentences. */
  const gap = ['ja', 'zh'].includes(useLocale()) ? '' : ' ';
  const install = (platform: SitePlatform) => (platform === told ? null : `${tNext(`${platform}.text`)}${gap}`);
  return (
    <section aria-labelledby={TITLE_ID} data-testid="download-differs">
      <h2 id={TITLE_ID} className={HEADING_CLASS}>
        {t('title')}
      </h2>
      <dl className="mt-4 grid gap-x-6 gap-y-6 md:grid-cols-2 xl:grid-cols-[minmax(0,3fr)_minmax(0,4fr)_minmax(0,4fr)_minmax(0,3fr)]">
        <Difference name="Mac">
          {install('mac')}
          {t('mac')}
        </Difference>
        {/* SignPath Foundation requires the download page to name it and link the policy. */}
        <Difference name="Windows" testId="download-windows-signing">
          {install('windows')}
          {t.rich('windows', SENTENCE_LINKS)}
        </Difference>
        <Difference name="Linux">
          {install('linux')}
          {t('linux')}
        </Difference>
        <Difference name={t('noneTitle')}>{t.rich('none', SENTENCE_LINKS)}</Difference>
      </dl>
    </section>
  );
}

function Difference({ name, testId, children }: { name: string; testId?: string; children: ReactNode }) {
  return (
    <div data-testid={testId} className="min-w-0 border-t border-[color:var(--color-divider)] pt-3">
      <dt className="text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{name}</dt>
      <dd className={cn(BODY_CLASS, 'mt-1')}>{children}</dd>
    </div>
  );
}
