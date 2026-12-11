import { focusWithoutTooltip } from '@/shared/ui/hints/tooltip';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { analysisArchiveWritable, appendAnalysisRecord, serializeAnalysisRecord } from '@/entities/analysis-record';
import type { AnalysisCaptureContext, AnalysisSaveState } from '@/features/acp-session';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { Chip, CloseButton, Disclosure, OntologyMapKindGlyph, useToast } from '@/shared/ui';

const KNOWN_KINDS = ['project', 'domain', 'capability', 'element', 'document', 'vault-readme'];

/**
 * Module-level on purpose: the workbench unmounts when its dock closes, and a saved record must not
 * toast again on reopen.
 */
const announcedSaveIds = new Set<string>();

function InlineAlert({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-card border border-[color:var(--color-danger-a32)] bg-[color:var(--color-danger-a08)] px-3 py-2 text-label leading-label text-[color:var(--color-danger-text)]">{children}</p>;
}

/**
 * The map dock's frame around the coding-agent conversation: its subject, its close button and the
 * save state of a recorded turn. The dock is the conversation alone:
 * `docs/records/decisions/2026-12-02-map-dock-conversation-only-df5426f8-07cc-4e89-998f-5dd7ad910c3f.md`.
 */
export function AnalysisWorkbench({ context, contextLabel, conversationLabel = null, contextKind = null, open, conversation, onClose, capture, returnFocusSelector, takesFocusOnOpen = true }: {
  context: Pick<AnalysisCaptureContext, 'handle' | 'writable'>;
  contextLabel: string;
  conversationLabel?: string | null;
  contextKind?: string | null;
  open: boolean;
  /** Still passed by the map dock; with one section a new request has nothing to switch to. */
  requestNonce?: number;
  conversation?: ReactNode;
  capture?: { state: AnalysisSaveState | null; setState: (state: AnalysisSaveState) => void };
  onClose: () => void;
  returnFocusSelector?: string;
  /** False when the panel comes back on its own, so focus stays where the person is. */
  takesFocusOnOpen?: boolean;
}) {
  const t = useTranslations('analysisWorkbench');
  const kindLabel = useTranslations('kinds');
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const takesFocusOnOpenRef = useLatestRef(takesFocusOnOpen);
  useEffect(() => {
    if (!open || !takesFocusOnOpenRef.current) return;
    const panel = panelRef.current;
    const isPageContainer = (element: Element | null) => element === document.body || Boolean(element?.matches('main, [role="main"]'));
    const active = document.activeElement;
    const origin = active instanceof HTMLElement && !isPageContainer(active) && !panel?.contains(active)
      ? active : null;
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      /*
       * Restore after the panel is gone or put away and the target is focusable;
       * stand down once focus moves elsewhere, or after about 0.66s.
       */
      let frames = 0;
      const restore = () => {
        const current = document.activeElement;
        if (!isPageContainer(current) && current?.isConnected && !panel?.contains(current)) return;
        const target = origin?.isConnected && !origin.closest('[inert]')
          ? origin : returnFocusSelector ? document.querySelector<HTMLElement>(returnFocusSelector) : null;
        const putAway = !panel?.isConnected || !!panel.closest('[inert]');
        if (putAway && target?.isConnected && !target.closest('[inert]')) {
          focusWithoutTooltip(target, { preventScroll: true });
          return;
        }
        if ((frames += 1) < 40) window.requestAnimationFrame(restore);
      };
      window.requestAnimationFrame(restore);
    };
  }, [open, returnFocusSelector, takesFocusOnOpenRef]);
  /* A failure is one readable sentence; the raw exception stays folded under it. */
  const [error, setError] = useState<{ sentence: string; detail: string | null } | null>(null);
  const setSaveState = capture?.setState;
  const writable = analysisArchiveWritable(context.handle, context.writable);
  const saved = capture?.state?.handle === context.handle ? capture.state : null;
  /* A saved record arrives as a toast; the foot keeps only saving in progress or an error with retry. */
  const toast = useToast();
  useEffect(() => {
    if (saved?.status !== 'saved' || announcedSaveIds.has(saved.id)) return;
    announcedSaveIds.add(saved.id);
    toast.show(t('save.saved'), 'success');
  }, [saved, t, toast]);

  function retrySave(state: AnalysisSaveState & { record: NonNullable<AnalysisSaveState['record']> }) {
    if (!context.handle) return;
    void appendAnalysisRecord(context.handle, state.record, context.writable)
      .then(() => setSaveState?.({ ...state, status: 'saved', error: null }))
      .catch((failure: unknown) => setError({ sentence: t('save.error'), detail: failure instanceof Error ? failure.message : String(failure) }));
  }
  function exportMarkdown(markdown: string, id: string) {
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = `${id}.md`; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* A named conversation subject outranks the selection's kind; a kind replaces the plain eyebrow. */
  const subjectKind = contextKind && !conversationLabel ? contextKind : null;
  return <section ref={panelRef} data-testid="analysis-workbench" onKeyDown={(event) => {
    if (event.key === 'Escape' && !event.defaultPrevented && !isImeComposing(event)) { event.stopPropagation(); onClose(); }
  }} className="flex min-h-0 flex-1 flex-col gap-3 break-keep text-body text-[color:var(--color-text-primary)] [&_summary]:content-center [@media(pointer:coarse)]:[&_summary]:min-h-[var(--touch-target-min)]">
    <header className="relative flex shrink-0 flex-wrap items-end justify-between gap-x-4 gap-y-2 pr-8">
      <div className="min-w-0 flex-1 basis-36">
        <p data-testid="analysis-workbench-eyebrow" className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-label leading-label text-[color:var(--color-text-secondary)]">
          {subjectKind
            ? <span className="inline-flex items-center gap-1 text-[color:var(--color-text-tertiary)]"><OntologyMapKindGlyph kind={subjectKind} size={11} />{kindLabel(KNOWN_KINDS.includes(subjectKind) ? subjectKind : 'unknown')}</span>
            : <span>{t('conversationTitle')}</span>}
        </p>
        <h2 className="break-words text-title font-[var(--font-weight-strong)]">{conversationLabel ?? contextLabel}</h2>
      </div>
      <CloseButton ref={closeRef} data-testid="analysis-workbench-close" className="absolute right-0 top-1" label={t('closeConversation')} onClick={onClose} />
    </header>
    {error ? <div data-testid="analysis-workbench-error" className="flex flex-col gap-1">
      <InlineAlert>{error.sentence}</InlineAlert>
      {error.detail ? <FailureDetail summary={t('errorDetails')} detail={error.detail} /> : null}
    </div> : null}
    {conversation ? <div className="flex min-h-0 flex-1 flex-col">{conversation}</div> : null}
    {saved && saved.status !== 'saved' ? <div role="status" data-testid="analysis-workbench-save" className="flex shrink-0 flex-wrap items-center gap-2 text-caption text-[color:var(--color-text-secondary)]">
      <span className="min-w-0 break-keep">{t(`save.${saved.status}`)}</span>
      {saved.status === 'error' ? <>
        {saved.error ? <FailureDetail summary={t('errorDetails')} detail={saved.error} /> : null}
        {saved.record ? <>
          {writable && !saved.record.qualification.reasons.includes('turn_origin_mismatch') ? <Chip size="lg" onClick={() => retrySave({ ...saved, record: saved.record! })}>{t('retrySave')}</Chip> : null}
          <Chip size="lg" onClick={() => exportMarkdown(serializeAnalysisRecord(saved.record!), saved.record!.id)}>{t('export')}</Chip>
        </> : saved.rawAnswer ? <Chip size="lg" onClick={() => exportMarkdown(saved.rawAnswer!, saved.id)}>{t('export')}</Chip> : null}
      </> : null}
    </div> : null}
  </section>;
}

function FailureDetail({ summary, detail }: { summary: string; detail: string }) {
  return <Disclosure summary={summary} className="min-w-0 text-[color:var(--color-text-tertiary)]">
    <pre className="mt-1 whitespace-pre-wrap break-all font-mono text-caption leading-caption">{detail}</pre>
  </Disclosure>;
}
