import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';

import { SectionIntro } from './SectionIntro';

const SECTION = cn(PAGE_GUTTER, 'mt-[var(--gateway-section-gap)]', 'w-full scroll-mt-24');

/**
 * Three steps from install to a map the agent reads, named with the app's own buttons. One still
 * line runs above them and the numbers carry the order: no drawing, nothing moves.
 */
export function StartSection() {
  const t = useTranslations('download.start');
  const tRail = useTranslations('navRail');
  const tConnect = useTranslations('agentConnect');

  const rows = [
    { title: t('step1.title'), body: t('step1.body') },
    { title: t('step2.title'), body: t('step2.body') },
    {
      title: t('step3.title'),
      body: t('step3.body', { agents: tRail('agents'), mcp: tRail('mcp'), connect: tConnect('short.connect') }),
    },
  ];

  return (
    <section id="start" data-testid="gateway-start-section" className={SECTION}>
      <div className={cn(PAGE_COLUMN, '@container min-w-0')}>
        <SectionIntro title={t('title')} />

        <ol
          data-testid="gateway-start-steps"
          className="mt-8 grid min-w-0 gap-x-10 gap-y-8 border-t border-[color:var(--color-divider)] @min-[52rem]:grid-cols-3"
        >
          {rows.map((row, index) => (
            <li key={row.title} className="min-w-0 pt-5">
              <span aria-hidden className="font-mono tabular-nums text-body-lg leading-body-lg text-[color:var(--color-text-tertiary)]">
                {index + 1}
              </span>
              <h3 className="mt-1.5 break-keep text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
                {row.title}
              </h3>
              <p className="mt-1.5 max-w-[26rem] break-keep text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
                {row.body}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
