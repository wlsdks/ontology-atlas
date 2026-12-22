import { useEffect, useState } from 'react';

import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { useSessionListReadEnabled } from '@/shared/lib/preferences/work-status-preferences';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { setAgentSessionsRead } from '@/shared/lib/work-status/tauri-work-status';

/** How often visible Git asks, as Monitor does; Rust reads the list at most once in 10 s for every screen together. */
export const AGENTS_ASK_MS = 2000;

/** Rust `AgentHere`: a Claude Code session in the open folder's worktree, and nothing else about it. */
export interface AgentHere {
  state: 'working' | 'waiting' | 'open';
  worktreeId: string;
}

/** Rust `AgentsHere`. */
interface AgentsHere {
  readSerial: number;
  /** Absent when nothing changed since the serial the ask held. */
  sessions?: AgentHere[];
}

/** `null` while a read runs or is switched off, so the caller keeps what it had. */
async function gitAgentsHere(vaultPath: string, readSerial: number | null): Promise<AgentsHere | null> {
  return (await nativeInvoke()?.<AgentsHere | null>('git_agents_here', { vaultPath, readSerial })) ?? null;
}

const NOBODY_SEEN: readonly AgentHere[] = [];

/**
 * The Claude Code sessions Atlas can see in the worktree of `vaultPath`, asked while the caller is
 * mounted, the window shows and the session-list switch is on. Empty also when the read is off or
 * failed: it never means that no agent works here. The names switch is Monitor's and Needs you's to
 * tell; this one leaves it alone.
 */
export function useAgentsHere(vaultPath: string): readonly AgentHere[] {
  const isOn = useSessionListReadEnabled();
  const [seen, setSeen] = useState({ vaultPath, sessions: NOBODY_SEEN });

  useEffect(() => {
    if (!isOn) void setAgentSessionsRead(false);
  }, [isOn]);

  useEffect(() => {
    if (!isOn) return undefined;
    let isOver = false;
    let heldSerial: number | null = null;
    /** Absent while an ask runs. */
    let next: CancelDelay | undefined;
    const ask = async () => {
      next = undefined;
      if (document.visibilityState === 'visible') {
        try {
          const answer = await gitAgentsHere(vaultPath, heldSerial);
          if (isOver) return;
          if (answer?.sessions) {
            heldSerial = answer.readSerial;
            setSeen({ vaultPath, sessions: answer.sessions });
          }
        } catch (error) {
          reportWebviewError('unhandledrejection', error);
          if (isOver) return;
          heldSerial = null;
          setSeen({ vaultPath, sessions: NOBODY_SEEN });
        }
      }
      next = pollAgain(() => void ask(), AGENTS_ASK_MS);
    };
    const askWhenShown = () => {
      if (document.visibilityState !== 'visible' || !next) return;
      next();
      void ask();
    };
    document.addEventListener('visibilitychange', askWhenShown);
    // Rust refuses every ask while it holds "off", so it hears "on" first.
    void setAgentSessionsRead(true).finally(() => {
      if (!isOver) void ask();
    });
    return () => {
      isOver = true;
      next?.();
      document.removeEventListener('visibilitychange', askWhenShown);
      // Switched on again, it starts from nothing.
      setSeen({ vaultPath, sessions: NOBODY_SEEN });
    };
  }, [vaultPath, isOn]);

  return isOn && seen.vaultPath === vaultPath ? seen.sessions : NOBODY_SEEN;
}
