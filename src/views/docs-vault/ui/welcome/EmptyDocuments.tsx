import { useState } from 'react';
import { FileText } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { useFailureSentence, type FailureCopy } from '@/shared/lib/failures/use-failure-sentence';
import { Button, FeatureStage, controlClass } from '@/shared/ui';
import { PAGE_STAGE_FILL } from '@/shared/ui/tokens/page-frame';

/**
 * A folder with no document yet, for a person who came to write one: the first document, made as the
 * "+" makes it, or the starter documents. `write` is null where the folder takes no write.
 */
export function EmptyDocuments({ write }: { write: { onCreate: () => void; onStarter: () => Promise<unknown> } | null }) {
  const t = useTranslations('docsVault.emptyFolder');
  const failureSentence = useFailureSentence();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<FailureCopy | null>(null);

  const makeStarter = async (run: () => Promise<unknown>) => {
    setError(null);
    setBusy(true);
    try {
      await run();
    } catch (caught) {
      setError(failureSentence(caught, t('starterFailed')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`${PAGE_STAGE_FILL} min-h-0 overflow-y-auto px-5`}>
      <FeatureStage
        data-testid="docs-empty-folder"
        art={() => (
          <div className="flex aspect-[2/1] items-center justify-center text-[color:var(--color-text-tertiary)]">
            <FileText size={96} strokeWidth={1.25} aria-hidden />
          </div>
        )}
        title={t('title')}
        body={write ? t('body') : undefined}
        action={write ? (
          <Button type="button" variant="primary" size="lg" data-testid="docs-empty-create" onClick={write.onCreate}>
            {t('create')}
          </Button>
        ) : undefined}
        note={write ? (
          <span className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
            {error ? (
              <span role="alert" data-failure-detail={error.detail ?? undefined} className="text-[color:var(--color-status-danger)]">
                {error.sentence}
              </span>
            ) : null}
            <button
              type="button"
              data-testid="docs-empty-starter"
              title={t('starterBody')}
              disabled={busy}
              onClick={() => void makeStarter(write.onStarter)}
              className={controlClass({ shape: 'link', tone: 'secondary', className: 'touch-hit-expand' })}
            >
              {busy ? t('starterBusy') : error ? t('retry') : t('starter')}
            </button>
          </span>
        ) : undefined}
      />
    </div>
  );
}
