import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';

/** Every way something leaves the computer, in the order a developer asks about them (`docs/guide/trust.md`). */
const ROWS = ['map', 'agent', 'update', 'pressed', 'site'] as const;

/**
 * What leaves your computer: one hairline table, what on the left and where it goes on the right.
 * Below `md` each row stacks, what over where. The guide's trust chapter lists every path.
 */
export function LeavesSection() {
  const t = useTranslations('download.leaves');
  return (
    <section
      id="leaves"
      data-testid="gateway-leaves"
      aria-labelledby="gateway-leaves-title"
      className={cn(PAGE_GUTTER, 'overview-section w-full scroll-mt-24')}
    >
      <div className={cn(PAGE_COLUMN, 'min-w-0')}>
        <h2
          id="gateway-leaves-title"
          className="break-keep text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]"
        >
          {t('title')}
        </h2>
        <div className="overview-window-edge mt-6">
          <table data-testid="gateway-leaves-table" className="w-full border-collapse text-left">
            <thead className="max-md:sr-only">
              <tr className="border-b border-[color:var(--color-divider)]">
                <th scope="col" className="w-[34%] py-2 pr-6 text-label leading-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-tertiary)]">
                  {t('columns.what')}
                </th>
                <th scope="col" className="py-2 text-label leading-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-tertiary)]">
                  {t('columns.where')}
                </th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr
                  key={row}
                  data-testid={`gateway-leaves-row-${row}`}
                  className="border-b border-[color:var(--color-divider)] max-md:flex max-md:flex-col max-md:gap-1 max-md:py-3"
                >
                  <th
                    scope="row"
                    className="break-keep py-2.5 pr-6 align-top text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] max-md:p-0"
                  >
                    {t(`rows.${row}.what`)}
                  </th>
                  <td className="max-w-[var(--measure-prose)] break-keep py-2.5 align-top text-body leading-body text-[color:var(--color-text-secondary)] max-md:p-0">
                    {t(`rows.${row}.where`)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 break-keep text-body leading-body text-[color:var(--color-text-tertiary)]">
          {t.rich('more', {
            guide: (chunks: ReactNode) => (
              <Link
                to="/$locale/guide/$segment/"
                params={{ segment: 'trust' }}
                data-testid="gateway-leaves-guide"
                className={controlClass({ shape: 'link', tone: 'accent', className: 'touch-hit-expand text-body leading-body' })}
              >
                {chunks}
              </Link>
            ),
          })}
        </p>
      </div>
    </section>
  );
}
