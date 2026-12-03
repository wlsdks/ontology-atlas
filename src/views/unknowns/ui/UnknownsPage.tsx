import { CircleHelp } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useDataSourceMode, useLocalVaultState } from '@/entities/vault-session';
import { OpenVaultCta } from '@/features/docs-vault-local';
import { cn } from '@/shared/lib/cn';
import { FeatureStage, PageHeaderBar, WaitStage } from '@/shared/ui';
import { PAGE_FRAME, PAGE_LEDE, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';

/** The destination's mark, standing alone until the screen draws its own figures. */
function UnknownsArtwork() {
  return (
    <div className="flex aspect-[2/1] items-center justify-center text-[color:var(--color-text-tertiary)]">
      <CircleHelp size={96} strokeWidth={1.25} aria-hidden />
    </div>
  );
}

/**
 * What the folder's concept documents record as unknown. Until the folder's reader lands, every
 * open folder reads as one with no rows.
 */
export function UnknownsPage() {
  const t = useTranslations('unknowns');
  const tSwitch = useTranslations('vaultSwitch');
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status');
  // A folder switching for another: the first opening keeps the open-a-folder stage, its button busy.
  const loading = mode === 'local' && (vault.status === 'opening' || vault.status === 'loading');
  const state = loading ? 'loading' : mode === 'no-folder' ? 'no-folder' : 'empty';

  return (
    <main
      id="main"
      tabIndex={-1}
      data-testid="unknowns"
      data-unknowns-state={state}
      className="atlas-scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]"
    >
      <PageHeaderBar frame="page" title={t('title')} />
      <div className={cn(PAGE_FRAME, PAGE_STAGE_FILL)}>
        {state === 'loading' ? (
          <WaitStage
            mark="mascot"
            delayed
            data-testid="unknowns-loading"
            className={PAGE_WAIT_LIFT}
            title={vault.handle?.name ? tSwitch('openingNamed', { name: vault.handle.name }) : tSwitch('openingUnnamed')}
          />
        ) : state === 'no-folder' ? (
          <FeatureStage
            data-testid="unknowns-no-folder"
            art={() => <UnknownsArtwork />}
            title={t('lede')}
            action={<OpenVaultCta testId="unknowns-open-vault" className="atlas-touch-floor atlas-touch-floor-wide" />}
          />
        ) : (
          <>
            <p className={`max-w-prose ${PAGE_LEDE}`}>{t('lede')}</p>
            <FeatureStage data-testid="unknowns-empty" art={() => <UnknownsArtwork />} title={t('empty')} />
          </>
        )}
      </div>
    </main>
  );
}
