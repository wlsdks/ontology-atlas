import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { OrganizationFlow } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { controlClass } from '@/shared/ui';

/**
 * The folder's processes at the drawing's left, most steps first as the answer orders them, the
 * one drawn marked; under them the work that has no steps yet, each with the action that finds
 * its flow in the sources.
 */
export function ProcessList({ flow, shown, onShow, findFor }: {
  flow: OrganizationFlow;
  shown: string | null;
  onShow: (slug: string) => void;
  findFor: (work: { slug: string; title: string }) => ReactNode;
}) {
  const t = useTranslations('organization');
  return (
    <nav aria-label={t('flow.processes')} data-testid="flow-processes" className="atlas-scroll-quiet flex w-52 flex-none flex-col gap-5 overflow-y-auto py-4 pl-4 pr-2">
      {flow.processes.length > 0 ? (
        <section className="flex flex-col gap-1">
          <h2 className="px-2 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('flow.processes')}</h2>
          <ul className="flex flex-col">
            {flow.processes.map((process) => (
              <li key={process.slug}>
                <button
                  type="button"
                  data-testid="flow-process"
                  data-process={process.slug}
                  aria-current={process.slug === shown ? 'true' : undefined}
                  onClick={() => onShow(process.slug)}
                  className={cn(
                    controlClass({ shape: 'row', size: 'sm', hoverSurface: 'lift', hoverInk: 'strong' }),
                    'w-full justify-between gap-3 text-[color:var(--color-text-secondary)] aria-[current=true]:bg-[color:var(--color-overlay-2)] aria-[current=true]:text-[color:var(--color-text-primary)]',
                  )}
                >
                  <span className="min-w-0 break-words text-left">{process.title}</span>
                  <span className="flex-none text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{t('flow.stepCount', { count: process.steps.length })}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {flow.withoutSteps.length > 0 ? (
        <section className="flex flex-col gap-1">
          <h2 className="px-2 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('flow.noSteps')}</h2>
          <ul className="flex flex-col gap-0.5">
            {flow.withoutSteps.map((work) => (
              <li key={work.slug} data-testid="flow-work-without-steps" className="flex flex-col items-start gap-0.5 px-2 py-1 text-body leading-body text-[color:var(--color-text-secondary)]">
                <span className="min-w-0 break-words">{work.title}</span>
                {findFor(work)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </nav>
  );
}
