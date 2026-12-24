import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useHeldValue, usePanelPresence } from '@/shared/lib/render-timing/use-presence';
import { Button } from '@/shared/ui';
import { DocumentBand, DocumentBandFold } from '@/widgets/docs-vault';
import type { DocumentBandContent } from '../../model/use-document-band';

interface Props {
  band: DocumentBandContent | null;
  busy: boolean;
  /** Present where the folder takes a write. */
  acts: { onFixLine: (line: number) => void; onDecided: () => void; onStillRight: () => void } | null;
  /** Present while the page draws words not in the file yet: a mark would vouch for the file's older ones. */
  onSaveFirst: (() => void) | null;
}

/** The one thing there is to do with a document, over its text: a fault, a question, or a text that moved on. */
export function PageBand({ band, busy, acts, onSaveFirst }: Props) {
  const t = useTranslations('docsVault.documentBand');
  const tUnsaved = useTranslations('docsVault.unsavedMark');
  const tHead = useTranslations('vaultWidgets.documentHead');
  const shown = useHeldValue(band, band ? `${band.mark} ${band.line} ${band.detail ?? ''}` : null);
  const { mounted, exiting } = usePanelPresence(band !== null);
  if (!shown || !mounted) return null;
  return (
    <DocumentBandFold exiting={exiting}>
      <DocumentBand mark={shown.mark} data-testid="docs-band" className="mt-6">
        <p className="text-balance break-keep text-title leading-title font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">
          {shown.line}
        </p>
        {shown.mark === 'fault' ? (
          <Act
            action={acts ? <Button size="sm" data-testid="docs-fix-line" onClick={() => acts.onFixLine(shown.fileLine!)}>{tHead('fixLine', { line: shown.fileLine! })}</Button> : null}
          >
            {shown.detail ? <code className="block truncate font-mono" title={shown.detail}>{shown.detail}</code> : null}
          </Act>
        ) : acts && onSaveFirst ? (
          <Act action={<Button size="sm" variant="outline" data-testid="doc-save-first" onClick={onSaveFirst}>{tUnsaved('open')}</Button>}>
            {tUnsaved('why')}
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
    </DocumentBandFold>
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
