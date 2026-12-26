import { focusWithoutTooltip } from '@/shared/ui/hints/tooltip';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { analysisArchiveWritable, appendAnalysisRecord, serializeAnalysisRecord } from '@/entities/analysis-record';
import type { AnalysisCaptureContext, AnalysisSaveState } from '@/features/acp-session';
import { focusWhenDrawn } from '@/shared/lib/focus-intent/focus-when-drawn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { useSaveTextFile } from '@/features/save-text-file';
import { Chip, useToast } from '@/shared/ui';
import { ConversationHeader, subjectKindMessageKey } from '@/shared/ui/agent-dock/conversation-header';
import { FailureDetails } from '@/shared/ui/status/failure-details';

/**
 * Module-level on purpose: the workbench unmounts when its dock closes, and a saved record must not
 * toast again on reopen.
 */
const announcedSaveIds = new Set<string>();

function InlineAlert({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-card border border-[color:var(--color-danger-a32)] bg-[color:var(--color-danger-a08)] px-3 py-2 text-label leading-label text-[color:var(--color-danger-text)]">{children}</p>;
}

const WAITS_FOR_PERSON = '[data-waits-for-person]';
const MESSAGE_BOX = '[data-message-box] textarea:not(:disabled)';

/**
 * The map dock's frame around the coding-agent conversation: its subject, its close button and the
 * save state of a recorded turn. The dock is the conversation alone:
 * `docs/records/decisions/2026-12-02-map-dock-conversation-only-df5426f8-07cc-4e89-998f-5dd7ad910c3f.md`.
 */
export function AnalysisWorkbench({ context, title = null, contextLabel, conversationLabel = null, contextKind = null, open, conversation, onClose, capture, returnFocusSelector, takesFocusOnOpen = true, fold = null }: {
  context: Pick<AnalysisCaptureContext, 'handle' | 'writable'>;
  /** The talk's own title, in place of what it is about. */
  title?: string | null;
  contextLabel: string;
  conversationLabel?: string | null;
  contextKind?: string | null;
  open: boolean;
  conversation?: ReactNode;
  capture?: { state: AnalysisSaveState | null; setState: (state: AnalysisSaveState) => void };
  onClose: () => void;
  returnFocusSelector?: string;
  /** Set where the panel folds into something that stands for it, by its close button; Escape still closes it. */
  fold?: { label: string; onFold: () => void } | null;
  /** False when the panel comes back on its own, so focus stays where the person is. */
  takesFocusOnOpen?: boolean;
}) {
  const t = useTranslations('analysisWorkbench');
  const saveTextFile = useSaveTextFile();
  const tKinds = useTranslations('kinds');
  const tFailure = useTranslations('acpChat.trouble');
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
    // The message box takes the cursor, so what is typed next is a message and Enter never closes the
    // conversation just opened; the close button holds it until the box can.
    const land = () => {
      const target = panel?.querySelector<HTMLElement>(WAITS_FOR_PERSON) ?? panel?.querySelector<HTMLElement>(MESSAGE_BOX);
      target?.focus({ preventScroll: true });
      if (target && document.activeElement === target) return true;
      if (!panel?.contains(document.activeElement)) closeRef.current?.focus({ preventScroll: true });
      return false;
    };
    const stopWaiting = panel ? focusWhenDrawn(panel, land) : () => {};
    return () => {
      stopWaiting();
      /*
       * Restore once the panel is gone or put away and the target is focusable, as the page's DOM
       * changes, and again if a route container takes focus back from it; stand down once focus moves
       * anywhere else or the person presses a key or the pointer.
       */
      const targetNow = () => (origin?.isConnected && !origin.closest('[inert]')
        ? origin : returnFocusSelector ? document.querySelector<HTMLElement>(returnFocusSelector) : null);
      const settle = () => {
        const current = document.activeElement;
        const target = targetNow();
        if (current === target) return;
        if (!isPageContainer(current) && current?.isConnected && !panel?.contains(current)) {
          stop();
          return;
        }
        const putAway = !panel?.isConnected || !!panel.closest('[inert]');
        if (putAway && target?.isConnected && !target.closest('[inert]')) focusWithoutTooltip(target, { preventScroll: true });
      };
      const observer = new MutationObserver(settle);
      function stop() {
        observer.disconnect();
        document.removeEventListener('focusin', settle, true);
        window.removeEventListener('keydown', stop, true);
        window.removeEventListener('pointerdown', stop, true);
      }
      observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['inert', 'hidden'] });
      document.addEventListener('focusin', settle, true);
      window.addEventListener('keydown', stop, true);
      window.addEventListener('pointerdown', stop, true);
      settle();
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
  const exportMarkdown = (text: string, id: string) => void saveTextFile({ fileName: `${id}.md`, text });

  /* A named conversation subject outranks the selection's kind; a kind replaces the plain eyebrow. */
  const subjectKind = contextKind && !conversationLabel ? contextKind : null;
  return <section ref={panelRef} data-testid="analysis-workbench" onKeyDown={(event) => {
    if (event.key === 'Escape' && !event.defaultPrevented && !isImeComposing(event)) { event.stopPropagation(); onClose(); }
  }} className={`flex min-h-0 flex-1 flex-col ${title === null ? 'gap-3' : 'gap-1'} break-keep text-body text-[color:var(--color-text-primary)] [&_summary]:content-center [@media(pointer:coarse)]:[&_summary]:min-h-[var(--touch-target-min)]`}>
    <ConversationHeader
      isPlain={title !== null}
      caption={t('conversationTitle')}
      title={title ?? conversationLabel ?? contextLabel}
      subject={subjectKind ? { kind: subjectKind, label: tKinds(subjectKindMessageKey(subjectKind)) } : null}
      closeLabel={fold?.label ?? t('closeConversation')}
      onClose={fold?.onFold ?? onClose}
      folds={fold !== null}
      closeRef={closeRef}
      closeTestId="analysis-workbench-close"
      eyebrowTestId="analysis-workbench-eyebrow"
    />
    {error ? <div data-testid="analysis-workbench-error" className="flex flex-col gap-1">
      <InlineAlert>{error.sentence}</InlineAlert>
      <FailureDetails label={tFailure('details')} raw={error.detail} />
    </div> : null}
    {conversation ? <div className="flex min-h-0 flex-1 flex-col">{conversation}</div> : null}
    {saved && saved.status !== 'saved' ? <div role="status" data-testid="analysis-workbench-save" className="flex shrink-0 flex-wrap items-center gap-2 text-caption text-[color:var(--color-text-secondary)]">
      <span className="min-w-0 break-keep">{t(`save.${saved.status}`)}</span>
      {saved.status === 'error' ? <>
        <FailureDetails label={tFailure('details')} raw={saved.error} />
        {saved.record ? <>
          {writable && !saved.record.qualification.reasons.includes('turn_origin_mismatch') ? <Chip size="lg" onClick={() => retrySave({ ...saved, record: saved.record! })}>{t('retrySave')}</Chip> : null}
          <Chip size="lg" onClick={() => exportMarkdown(serializeAnalysisRecord(saved.record!), saved.record!.id)}>{t('export')}</Chip>
        </> : saved.rawAnswer ? <Chip size="lg" onClick={() => exportMarkdown(saved.rawAnswer!, saved.id)}>{t('export')}</Chip> : null}
      </> : null}
    </div> : null}
  </section>;
}

