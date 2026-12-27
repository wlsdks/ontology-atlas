import { useEffect, useRef, type RefObject } from 'react';

import { useLatestRef } from '@/shared/lib/use-latest-ref';

import type { AgentTalkPanelProps } from './chat-panel-props';

interface SessionStartOptions {
  sessionEnabled: boolean;
  resumeFirst: AgentTalkPanelProps['resumeFirst'];
  /** The person stopped connecting: nothing starts until they ask for something again. */
  connectStoppedRef: RefObject<boolean>;
  /** Ends that stop for another conversation, where the request it held back is not sent. */
  startOverRef: RefObject<() => void>;
  start: () => Promise<void>;
  restOn: (sessionId: string) => Promise<void> | null;
}

/**
 * Starts the panel's agent once its screen is ready for it. A panel that is already there when the
 * person asks for another conversation moves to that one first; its composer keeps what was typed.
 */
export function useSessionStart({ sessionEnabled, resumeFirst, connectStoppedRef, startOverRef, start, restOn }: SessionStartOptions): void {
  // A new panel's own first start opens the conversation it was asked for.
  const answeredAsk = useRef(resumeFirst);
  const moving = useRef(false);
  const enabled = useLatestRef(sessionEnabled);
  useEffect(() => {
    if (resumeFirst && answeredAsk.current !== resumeFirst) {
      answeredAsk.current = resumeFirst;
      const moved = restOn(resumeFirst.sessionId);
      if (moved) {
        moving.current = true;
        startOverRef.current();
        void moved.then(() => {
          moving.current = false;
          if (enabled.current) void start();
        });
      }
    }
    if (!sessionEnabled || moving.current || connectStoppedRef.current) return;
    void start();
  }, [connectStoppedRef, enabled, restOn, resumeFirst, sessionEnabled, start, startOverRef]);
}
