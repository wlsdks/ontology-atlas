import { useCallback, useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import type { GrayAreaRun } from '@/features/gray-area';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { useIsHeldBack, type AcpChatPanelProps } from '@/widgets/acp-chat-panel';

import { askedQuestions, type GrayAreaBasis } from './asked-questions';

/** What the conversation tells of the question asked from the panel. */
export type GrayAreaAskReports = Required<Pick<AcpChatPanelProps, 'onTurnStarted' | 'onTurnWorkChange' | 'onTurnStopChange' | 'onTurnEnded' | 'onOpeningRequestUnsent' | 'turnOutlivesScreen'>>;

/**
 * The one question the panel has with the agent. Its conversation runs in a seat of its own while the
 * dock is closed, so asking opens nothing and the panel says what the agent does.
 *
 * `onReturn` gets the basis of a question that went on while the map was away, so the map seats its
 * conversation again.
 */
export function useGrayAreaAsk(vaultPath: string | null, onReturn: (basis: GrayAreaBasis) => void) {
  const t = useTranslations('acpChat');
  const read = () => askedQuestions.read(vaultPath);
  const asked = useSyncExternalStore(askedQuestions.subscribe, read, read);

  const returned = useLatestRef(onReturn);
  useLayoutEffect(() => {
    const left = askedQuestions.read(vaultPath);
    if (!vaultPath || left?.state !== 'running') return;
    if (left.stop) returned.current(left.basis);
    // Its conversation went with the map, so nothing works on it.
    else askedQuestions.change(vaultPath, { state: 'broken' });
  }, [returned, vaultPath]);

  const refuse = useCallback((nonce: number) => {
    if (vaultPath && askedQuestions.read(vaultPath)?.basis.nonce === nonce) askedQuestions.change(vaultPath, { state: 'refused', stop: null });
  }, [vaultPath]);
  const forget = useCallback(() => { if (vaultPath) askedQuestions.putAway(vaultPath); }, [vaultPath]);

  const reports = useMemo((): GrayAreaAskReports | null => vaultPath === null ? null : {
    turnOutlivesScreen: ({ text }) => askedQuestions.read(vaultPath)?.basis.text === text,
    onTurnStarted({ text }) {
      askedQuestions.began(vaultPath, text);
      return null;
    },
    onTurnWorkChange(work) {
      if (work) askedQuestions.change(vaultPath, { work });
    },
    onTurnStopChange(stop) {
      askedQuestions.change(vaultPath, { stop });
    },
    onOpeningRequestUnsent: refuse,
    onTurnEnded({ ended, panelGone = false }) {
      if (ended === 'failed') askedQuestions.failed(vaultPath, panelGone);
      else askedQuestions.change(vaultPath, { state: ended === 'answered' ? 'answered' : 'stopped', stop: null });
    },
  }, [refuse, vaultPath]);

  const held = useIsHeldBack(vaultPath && `map-check:${vaultPath}:`);
  const run = useMemo((): GrayAreaRun | null => {
    if (!asked?.shown) return null;
    const { work } = asked;
    const act = work?.label && (work.label.kind === 'known' ? t(`tool.${work.label.text}` as Parameters<typeof t>[0])
      : work.label.kind === 'kind' ? t(`toolKind.${work.label.text}` as Parameters<typeof t>[0]) : work.label.text);
    return {
      finding: asked.finding, state: asked.state, startedAt: asked.startedAt, waiting: work?.asking ?? false, held: held && !asked.began,
      step: act ? { act, target: work?.target ?? null } : null, onStop: asked.stop,
    };
  }, [asked, held, t]);

  /** The last question's number, which its conversation keeps after the answer. */
  return { run, nonce: asked?.basis.nonce ?? null, begin: askedQuestions.ask, refuse, forget, reports };
}

export type GrayAreaAsk = ReturnType<typeof useGrayAreaAsk>;
