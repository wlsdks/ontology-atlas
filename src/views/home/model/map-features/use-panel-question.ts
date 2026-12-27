import { useCallback, useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import type { QuestionRun } from '@/shared/lib/features/map-seat';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { useIsHeldBack, type AgentTalkPanelProps } from '@/widgets/agent-talk-panel';

import { askedQuestions, type QuestionBasis } from './panel-questions';

/** What the conversation tells of the question asked from the panel. */
export type PanelQuestionReports = Required<Pick<AgentTalkPanelProps, 'onTurnStarted' | 'onTurnWorkChange' | 'onTurnStopChange' | 'onTurnEnded' | 'onOpeningRequestUnsent' | 'turnOutlivesScreen'>>;

/**
 * The one question a panel of the map has with the agent. Its conversation runs in a seat of its own while the
 * dock is closed, so asking opens nothing and the panel says what the agent does.
 *
 * `onReturn` gets the basis of a question that went on while the map was away, so the map seats its
 * conversation again.
 */
export function usePanelQuestion(vaultPath: string | null, onReturn: (basis: QuestionBasis) => void) {
  const t = useTranslations('agentTalk');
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

  const reports = useMemo((): PanelQuestionReports | null => vaultPath === null ? null : {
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

  const held = useIsHeldBack(vaultPath && `map-question:${vaultPath}:`);
  const run = useMemo((): QuestionRun | null => {
    if (!asked?.shown) return null;
    const { work } = asked;
    const act = work?.label && (work.label.kind === 'known' ? t(`tool.${work.label.text}` as Parameters<typeof t>[0])
      : work.label.kind === 'kind' ? t(`toolKind.${work.label.text}` as Parameters<typeof t>[0]) : work.label.text);
    return {
      about: asked.about, state: asked.state, startedAt: asked.startedAt, waiting: work?.asking ?? false, held: held && !asked.began,
      step: act ? { act, target: work?.target ?? null } : null, onStop: asked.stop,
    };
  }, [asked, held, t]);

  /** The last question's number, which its conversation keeps after the answer. */
  return { run, feature: asked?.feature ?? null, nonce: asked?.basis.nonce ?? null, begin: askedQuestions.ask, refuse, forget, reports };
}

export type PanelQuestionSeat = ReturnType<typeof usePanelQuestion>;
