import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { BODY_CLASS, HEADING_CLASS } from './text-class';
import { SENTENCE_LINKS } from './way-in-links';

const TITLE_ID = 'download-differs-title';

/** What a person acts on after the install that is not the same on every system, and the devices with no app. */
export function Differences() {
  const t = useTranslations('download.files.differs');
  return (
    <section aria-labelledby={TITLE_ID} data-testid="download-differs">
      <h2 id={TITLE_ID} className={HEADING_CLASS}>
        {t('title')}
      </h2>
      <dl className="mt-4 divide-y divide-[color:var(--color-divider)]">
        <Difference name="Mac">{t('mac')}</Difference>
        {/* SignPath Foundation requires the download page to name it and link the policy. */}
        <Difference name="Windows" testId="download-windows-signing">
          {t.rich('windows', SENTENCE_LINKS)}
        </Difference>
        <Difference name="Linux">{t('linux')}</Difference>
        <Difference name={t('noneTitle')}>{t.rich('none', SENTENCE_LINKS)}</Difference>
      </dl>
    </section>
  );
}

function Difference({ name, testId, children }: { name: string; testId?: string; children: ReactNode }) {
  return (
    <div data-testid={testId} className="grid min-w-0 gap-x-4 gap-y-1 py-3 sm:grid-cols-[8rem_minmax(0,1fr)] xl:grid-cols-[12.5rem_minmax(0,1fr)]">
      <dt className="text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{name}</dt>
      <dd className={cn(BODY_CLASS, 'max-w-[62.5rem]')}>{children}</dd>
    </div>
  );
}
