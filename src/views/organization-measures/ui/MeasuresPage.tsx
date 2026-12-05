import { useTranslations } from 'use-intl';

import { useDataSourceMode, useLocalVaultState } from '@/entities/vault-session';
import { cn } from '@/shared/lib/cn';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { isOrganizationFolder } from '@/shared/lib/vault-folder/vault-shape';
import { Button, PageHeaderBar, WaitStage } from '@/shared/ui';
import { PAGE_FRAME, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';

import { useMeasuresRead } from '../model/use-measures-read';

type MeasuresState = 'loading' | 'reading' | 'failed' | 'rows';

/**
 * `/measures`: for each goal of an organization folder, whether its number has moved and how far
 * the comparison can be trusted. The folder is read on arrival and after its files change; a
 * re-read keeps what was read.
 */
export function MeasuresPage() {
  const t = useTranslations('organization');
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status', 'manifest');
  const vaultLoading = mode === 'local' && (vault.status === 'opening' || vault.status === 'loading');
  const organizationFolder = isOrganizationFolder(vault.manifest?.docs ?? []);
  const rootPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  const read = useMeasuresRead(organizationFolder && !vaultLoading ? rootPath : null, vault.manifest);
  const state: MeasuresState = vaultLoading ? 'loading' : read.failed ? 'failed' : read.value ? 'rows' : 'reading';

  return (
    <div className="atlas-scroll-quiet relative flex min-h-0 flex-1 overflow-y-auto bg-[color:var(--color-canvas)]">
      <main
        id="main"
        tabIndex={-1}
        data-testid="measures"
        data-measures-state={state}
        className="flex min-h-full min-w-0 flex-1 flex-col self-start text-[color:var(--color-text-primary)]"
      >
        <PageHeaderBar frame="page" title={t('measures.title')} />
        <div className={cn(PAGE_FRAME, state !== 'rows' && PAGE_STAGE_FILL)}>
          {state === 'loading' || state === 'reading' ? (
            <WaitStage mark="mascot" delayed data-testid="measures-reading" className={PAGE_WAIT_LIFT} title={t('measures.reading')} />
          ) : state === 'failed' ? (
            <WaitStage
              title={t('readFailed')}
              data-testid="measures-failed"
              className={PAGE_WAIT_LIFT}
              action={(
                <Button type="button" variant="outline" className="mt-5 atlas-touch-floor" onClick={read.retry} data-testid="measures-read-again">
                  {t('readAgain')}
                </Button>
              )}
            />
          ) : (
            <div className="flex min-w-0 flex-col gap-4">
              {read.staleAfterFailure ? (
                <p data-testid="measures-kept" role="status" className="text-label leading-label text-[color:var(--color-text-tertiary)]">
                  {t('measures.readFailedKept')}
                </p>
              ) : null}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
