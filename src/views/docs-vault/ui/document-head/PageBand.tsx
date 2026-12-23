import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useHeldValue, usePanelPresence } from '@/shared/lib/render-timing/use-presence';
import { Button } from '@/shared/ui';
import { DocumentBand } from '@/widgets/docs-vault';
import type { DocumentBandContent } from '../../model/use-document-band';

interface Props {
  band: DocumentBandContent | null;
  busy: boolean;
  /** Present where the folder takes a write. */
  acts: { onFixLine: (line: number) => void; onDecided: () => void; onStillRight: () => void } | null;
}

/** The one thing there is to do with a document, over its text: a fault, a question, or a text that moved on. */
export function PageBand({ band, busy, acts }: Props) {
  const t = useTranslations('docsVault.documentBand');
  const shown = useHeldValue(band, band ? `${band.mark} ${band.line} ${band.detail ?? ''}` : null);
  const { mounted, exiting } = usePanelPresence(band !== null);
  if (!shown || !mounted) return null;
  return (
    <div
      inert={exiting || undefined}
      className={cn(
        'mx-auto grid max-w-[var(--measure-doc-column)] transition-[grid-template-rows,opacity] duration-[var(--motion-fast)] ease-[var(--motion-ease)] motion-reduce:transition-none',
        exiting ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100',
      )}
    >
      <div className="min-h-0 overflow-hidden">
        <DocumentBand mark={shown.mark} data-testid="docs-band" className="mt-6">
          <p className="text-balance break-keep text-title leading-title font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">
            {shown.line}
          </p>
          {shown.mark === 'fault' ? (
            <Act
              action={acts ? <Button size="sm" data-testid="docs-fix-line" onClick={() => acts.onFixLine(shown.fileLine!)}>{t('fixLine', { line: shown.fileLine! })}</Button> : null}
            >
              {shown.detail ? <code className="block truncate font-mono" title={shown.detail}>{shown.detail}</code> : null}
            </Act>
          ) : acts ? (
            <Act
              action={shown.mark === 'question'
                ? <Button size="sm" variant="outline" disabled={busy} data-testid="doc-review-release" onClick={acts.onDecided}>{t('markDecided')}</Button>
                : <Button size="sm" variant="outline" disabled={busy} data-testid="doc-review-action" onClick={acts.onStillRight}>{t('stillRight')}</Button>}
            >
              {t(shown.mark === 'question' ? 'decidedEffect' : 'stillRightEffect')}
            </Act>
          ) : null}
        </DocumentBand>
      </div>
    </div>
  );
}

function Act({ action, children }: { action: ReactNode; children: ReactNode }) {
  return (
    <div className="mt-3 flex items-center gap-4">
      {action ? <span className="flex-none">{action}</span> : null}
      <div className="min-w-0 flex-1 break-keep text-body leading-body text-[color:var(--color-text-tertiary)]">{children}</div>
    </div>
  );
}
