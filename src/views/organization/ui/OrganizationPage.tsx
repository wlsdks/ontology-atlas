import { useMemo } from 'react';
import { Building2 } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useDataSourceMode, useLocalVaultState } from '@/entities/vault-session';
import { OpenVaultCta } from '@/features/docs-vault-local';
import { cn } from '@/shared/lib/cn';
import { buttonVariants, FeatureStage, PageHeaderBar, WaitStage } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { PAGE_FRAME, PAGE_LEDE, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';

import { countOrganizationDocuments } from '../model/organization-document-counts';

const TOUCH = 'atlas-touch-floor atlas-touch-floor-wide';

/** The destination's mark, standing alone until the screen draws its own figures. */
function OrganizationArtwork() {
  return (
    <div className="flex aspect-[2/1] items-center justify-center text-[color:var(--color-text-tertiary)]">
      <Building2 size={96} strokeWidth={1.25} aria-hidden />
    </div>
  );
}

/**
 * How the open organization folder runs. It reads only the folder's documents under
 * `organization/`; nothing here calls the rules that judge them.
 */
export function OrganizationPage() {
  const t = useTranslations('organization');
  const tSwitch = useTranslations('vaultSwitch');
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'manifest', 'status');
  const counts = useMemo(() => countOrganizationDocuments(vault.manifest?.docs ?? []), [vault.manifest?.docs]);
  // A folder switching for another: the first opening keeps the open-a-folder stage, its button busy.
  const loading = mode === 'local' && (vault.status === 'opening' || vault.status === 'loading');
  const state = loading ? 'loading' : mode === 'no-folder' ? 'no-folder' : counts.total === 0 ? 'empty' : 'documents';

  return (
    <main
      id="main"
      tabIndex={-1}
      data-testid="organization"
      data-organization-state={state}
      className="atlas-scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]"
    >
      <PageHeaderBar frame="page" title={t('title')} />
      <div className={cn(PAGE_FRAME, PAGE_STAGE_FILL)}>
        {state === 'loading' ? (
          <WaitStage
            mark="mascot"
            delayed
            data-testid="organization-loading"
            className={PAGE_WAIT_LIFT}
            title={vault.handle?.name ? tSwitch('openingNamed', { name: vault.handle.name }) : tSwitch('openingUnnamed')}
          />
        ) : state === 'no-folder' ? (
          <FeatureStage
            data-testid="organization-no-folder"
            art={() => <OrganizationArtwork />}
            title={t('lede')}
            action={<OpenVaultCta testId="organization-open-vault" className={TOUCH} />}
          />
        ) : state === 'empty' ? (
          <>
            <p className={`max-w-prose ${PAGE_LEDE}`}>{t('lede')}</p>
            <FeatureStage
              data-testid="organization-empty"
              art={() => <OrganizationArtwork />}
              title={t('emptyTitle')}
              body={t('emptyBody')}
              action={
                <Link
                  to="/$locale/library/"
                  search={{ tab: 'sources' }}
                  data-testid="organization-open-sources"
                  className={cn(buttonVariants({ variant: 'primary', size: 'lg' }), TOUCH)}
                >
                  {t('openSources')}
                </Link>
              }
            />
          </>
        ) : (
          <div className="grid gap-4">
            <p className={`max-w-prose ${PAGE_LEDE}`}>{t('lede')}</p>
            <p data-testid="organization-document-count" className="text-body text-[color:var(--color-text-secondary)]">
              {t('documentCount', { count: counts.total })}
            </p>
            <dl data-testid="organization-document-types" className="grid max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-body">
              {counts.byType.map(({ type, count }) => (
                <div key={type} className="contents">
                  <dt className="font-mono text-[color:var(--color-text-secondary)]">{type}</dt>
                  <dd className="text-right tabular-nums text-[color:var(--color-text-primary)]">{count}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>
    </main>
  );
}
