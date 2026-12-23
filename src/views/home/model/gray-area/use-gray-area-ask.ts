import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { GrayAreaRun } from '@/features/gray-area';
import type { AcpChatPanelProps } from '@/widgets/acp-chat-panel';

type Work = Parameters<NonNullable<AcpChatPanelProps['onTurnWorkChange']>>[0];
/** What the conversation tells of the question asked from the panel. */
export type GrayAreaAskReports = Required<Pick<AcpChatPanelProps, 'onTurnWorkChange' | 'onTurnStopChange' | 'onTurnEnded'>>;

interface Asked {
  nonce: number;
  finding: string;
  startedAt: number;
  state: GrayAreaRun['state'];
  work: Work;
  stop: (() => void) | null;
}

/**
 * The one question the panel has with the agent. Its conversation runs in a seat of its own while the
 * dock is closed, so asking opens nothing and the panel says what the agent does.
 */
export function useGrayAreaAsk() {
  const t = useTranslations('acpChat');
  const [asked, setAsked] = useState<Asked | null>(null);
  /** The last question's number, which its conversation keeps after the answer. */
  const [nonce, setNonce] = useState<number | null>(null);
  /** The turn under way is the question's own; the same conversation can go on to another. */
  const own = useRef(false);

  const begin = useCallback((number: number, finding: string) => {
    own.current = true;
    setNonce(number);
    setAsked({ nonce: number, finding, startedAt: Date.now(), state: 'running', work: null, stop: null });
  }, []);
  const refuse = useCallback((number: number) => {
    own.current = false;
    setAsked((now) => (now?.nonce === number ? { ...now, state: 'refused', stop: null } : now));
  }, []);
  const forget = useCallback(() => setAsked((now) => (now?.state === 'running' ? now : null)), []);

  const reports = useMemo((): GrayAreaAskReports => ({
    onTurnWorkChange(work) {
      if (own.current && work) setAsked((now) => now && { ...now, work });
    },
    onTurnStopChange(stop) {
      if (own.current) setAsked((now) => now && { ...now, stop });
    },
    onTurnEnded({ ended }) {
      if (!own.current) return;
      own.current = false;
      // An answer is read from the folder's own record of it; only a turn without one is said here.
      setAsked((now) => (ended === 'answered' ? null : now && { ...now, state: 'stopped', stop: null }));
    },
  }), []);

  const run = useMemo((): GrayAreaRun | null => {
    if (!asked) return null;
    const { work } = asked;
    const act = work?.label && (work.label.kind === 'known' ? t(`tool.${work.label.text}` as Parameters<typeof t>[0])
      : work.label.kind === 'kind' ? t(`toolKind.${work.label.text}` as Parameters<typeof t>[0]) : work.label.text);
    return {
      finding: asked.finding, state: asked.state, startedAt: asked.startedAt, waiting: work?.asking ?? false,
      step: act ? { act, target: work?.target ?? null } : null, onStop: asked.stop,
    };
  }, [asked, t]);

  return { run, nonce, begin, refuse, forget, reports };
}

export type GrayAreaAsk = ReturnType<typeof useGrayAreaAsk>;
