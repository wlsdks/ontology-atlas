import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { Button } from '@/shared/ui/controls/button';
import { OntologyMapKindGlyph } from '@/shared/ui/ontology-node/map-kind-glyph';
import { Dialog } from '@/shared/ui/surfaces/dialog';

const DRAFTED_KINDS = ['project', 'domain', 'capability', 'element'] as const;

/**
 * What Code will do, drawn before any picker opens: your project, an `atlas/` folder inside it,
 * a coding agent drafting concepts, and what leaves the Mac. Choose code folder (focused, so Enter
 * presses it) opens the project picker; Escape and Cancel close it with nothing picked.
 */
export function CodeExplainerDialog({
  open,
  onContinue,
  onCancel,
  onExited,
}: {
  open: boolean;
  onContinue: () => void;
  onCancel: () => void;
  /** Runs once the dialog has left the screen, for a host that puts focus back itself. */
  onExited?: () => void;
}) {
  const t = useTranslations('firstRunStarter');
  const titleId = useId();
  const continueRef = useRef<HTMLButtonElement>(null);
  const focusIntent = useFocusIntent();
  useEffect(() => {
    if (open) focusIntent.focus(continueRef, { preventScroll: true });
  }, [open, focusIntent]);

  return (
    <Dialog open={open} onClose={onCancel} onExited={onExited} labelledBy={titleId} size="md" initialFocus="none" testId="code-explainer">
      <h2 id={titleId} className="break-keep text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
        {t('codeExplainTitle')}
      </h2>
      <ol className="mt-4 grid list-none grid-cols-3 gap-6 p-0" data-testid="code-explainer-steps">
        <FlowStep label={t('codeExplainPick')} note={t('codeExplainPickNote')} first>
          <AtlasIcon name="code" size={20} />
        </FlowStep>
        <FlowStep label={t('codeExplainFolder')} note={t('codeExplainFolderNote')} lit>
          <span className="flex items-center gap-1.5 font-mono text-body text-[color:var(--color-text-primary)]">
            <AtlasIcon name="folder" size={18} />
            atlas/
          </span>
        </FlowStep>
        <FlowStep label={t('codeExplainDraft')} note={t('codeExplainReview')}>
          <span className="flex items-center gap-1.5">
            {DRAFTED_KINDS.map((kind) => (
              <OntologyMapKindGlyph key={kind} kind={kind} size={16} />
            ))}
          </span>
        </FlowStep>
      </ol>
      <p className="mt-4 flex items-start gap-2 break-keep rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] px-3 py-2 text-label text-[color:var(--color-text-tertiary)]">
        <span className="mt-px shrink-0">
          <AtlasIcon name="lock" size={14} />
        </span>
        {t('codeExplainTrust')}
      </p>
      <div className="mt-5 flex items-center justify-end gap-2">
        <Button variant="outline" onClick={onCancel} data-testid="code-explainer-cancel">
          {t('buildFromCodeCancel')}
        </Button>
        <Button ref={continueRef} onClick={onContinue} data-testid="code-explainer-continue">
          {t('codeExplainContinue')}
        </Button>
      </div>
    </Dialog>
  );
}

/** One stage of the flow: its picture, a label and one short note, led by an order arrow. */
function FlowStep({ label, note, first = false, lit = false, children }: { label: string; note: string; first?: boolean; lit?: boolean; children: ReactNode }) {
  return (
    <li className="relative grid content-start justify-items-center gap-1.5 text-center">
      {!first && (
        <span aria-hidden className="absolute -left-5 top-5 text-[color:var(--color-text-quaternary)]">
          →
        </span>
      )}
      <span
        className={
          lit
            ? 'grid h-11 w-full place-items-center rounded-chip border border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-primary)]'
            : 'grid h-11 w-full place-items-center rounded-chip border border-[color:var(--color-divider)] bg-[color:var(--color-elevated)] text-[color:var(--color-text-secondary)]'
        }
      >
        {children}
      </span>
      <span className="break-keep text-body text-[color:var(--color-text-primary)]">{label}</span>
      <span className="break-keep text-label text-[color:var(--color-text-tertiary)]">{note}</span>
    </li>
  );
}
