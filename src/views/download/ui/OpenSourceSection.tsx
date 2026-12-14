import { Star } from 'lucide-react';
import { useFormatter, useTranslations } from 'use-intl';

import { GITHUB_REPO_URL } from '@/shared/config/site/social-links';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { buttonVariants } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { REPO_FACTS } from '../model/repo-facts.generated';
import { SectionIntro } from './SectionIntro';

/**
 * What being open source gives the person installing: one repository, its license and star count,
 * and the way to it. The count comes from a committed file with the day it was read; the page asks
 * GitHub nothing. The repository's own pages hold the rest (contributing, security, issues).
 */
export function OpenSourceSection() {
  const t = useTranslations('download.source');
  const format = useFormatter();
  const readOn = format.dateTime(new Date(`${REPO_FACTS.readOn}T00:00:00Z`), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  const stats = [
    { key: 'stars', label: t('stars'), value: format.number(REPO_FACTS.stars) },
    { key: 'license', label: t('license'), value: t('licenseValue') },
  ];

  return (
    <section
      id="source"
      data-testid="gateway-source-section"
      className={cn(PAGE_GUTTER, 'mt-[var(--gateway-section-gap)]', 'w-full scroll-mt-24')}
    >
      <div className={cn(PAGE_COLUMN, 'flex min-w-0 flex-col')}>
        <SectionIntro title={t('title')} sub={t('sub')} />

        <dl className="mt-10 grid min-w-0 max-w-[32rem] grid-cols-2 gap-x-6">
          {stats.map((stat) => (
            <div key={stat.key} className="flex min-w-0 flex-col-reverse">
              <dt className="mt-1 text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
                {stat.label}
              </dt>
              <dd
                data-testid={`gateway-source-${stat.key}`}
                className="text-hero-lg leading-hero-lg font-[var(--font-weight-signature)] tabular-nums tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]"
              >
                {stat.value}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-body leading-body text-[color:var(--color-text-tertiary)]">
          {t('readOn', { date: readOn })}
        </p>

        <a
          href={GITHUB_REPO_URL}
          target="_blank"
          rel="noreferrer noopener"
          data-testid="gateway-source-star"
          className={cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'mt-8 w-fit shrink-0')}
        >
          <Star size={ICON_SIZE.md} aria-hidden />
          {t('star')}
        </a>
      </div>
    </section>
  );
}
