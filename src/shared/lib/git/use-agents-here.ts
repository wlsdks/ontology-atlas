import { useEffect, useState } from 'react';

import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { useSessionListReadEnabled } from '@/shared/lib/preferences/work-status-preferences';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { createSwitchedRead } from '@/shared/lib/work-status/late-read';
import { setAgentSessionsRead } from '@/shared/lib/work-status/tauri-work-status';

/** How often visible Git asks, as Monitor does; Rust reads the list at most once in 10 s for every screen together. */
export const AGENTS_ASK_MS = 2000;

/** Rust `AgentHere`: a Claude Code session in a worktree of the open repository, and nothing else about it. */
export interface AgentHere {
  state: 'working' | 'waiting' | 'open';
  worktreeId: string;
}

/** Rust `AgentsHere`. */
interface AgentsHere {
  readSerial: number;
  /** The open folder's own worktree. */
  openWorktreeId: string | null;
  /** Absent when nothing changed since the serial the ask held. */
  sessions?: AgentHere[];
}

/** `null` while a read runs, is not switched on or cannot tell which programs run, so the caller keeps what it had. */
async function gitAgentsHere(vaultPath: string, readSerial: number | null): Promise<AgentsHere | null> {
  return (await nativeInvoke()?.<AgentsHere | null>('git_agents_here', { vaultPath, readSerial })) ?? null;
}

export interface AgentsSeen {
  /** In the open folder's own worktree: the only ones a commit, a switch or a stash there has to mind. */
  here: readonly AgentHere[];
  /** In every worktree of the repository, those `here` included. */
  everywhere: readonly AgentHere[];
}

const NOBODY_SEEN: AgentsSeen = { here: [], everywhere: [] };

/**
 * The Claude Code sessions Atlas can see in the repository of `vaultPath`, asked while the caller is
 * mounted, the window shows and the session-list switch is on. Empty also when the read is off or
 * failed: it never means that no agent works here. The names switch is Monitor's and Needs you's to
 * tell; this one leaves it alone.
 */
export function useAgentsHere(vaultPath: string | null): AgentsSeen {
  const isOn = useSessionListReadEnabled();
  const [seen, setSeen] = useState<{ vaultPath: string | null; agents: AgentsSeen }>({ vaultPath, agents: NOBODY_SEEN });

  useEffect(() => {
    if (!isOn) void setAgentSessionsRead(false);
  }, [isOn]);

  useEffect(() => {
    if (!isOn || vaultPath === null) return undefined;
    let isOver = false;
    /** Rust answers no ask before it hears "on", so one that was lost is sent again. */
    const list = createSwitchedRead(() => setAgentSessionsRead(true), AGENTS_ASK_MS);
    let heldSerial: number | null = null;
    /** Absent while an ask runs. */
    let next: CancelDelay | undefined;
    const ask = async () => {
      next = undefined;
      if (document.visibilityState === 'visible') {
        try {
          const reply = await list.ask(async () =>
            isOver ? 'unwanted' : { kind: 'ok', value: await gitAgentsHere(vaultPath, heldSerial) },
          );
          if (isOver) return;
          if (reply.kind === 'ok' && reply.value?.sessions) {
            heldSerial = reply.value.readSerial;
            const { openWorktreeId, sessions } = reply.value;
            const here = sessions.filter((session) => session.worktreeId === openWorktreeId);
            setSeen({ vaultPath, agents: { here, everywhere: sessions } });
          }
        } catch (error) {
          reportWebviewError('unhandledrejection', error);
          if (isOver) return;
          heldSerial = null;
          setSeen({ vaultPath, agents: NOBODY_SEEN });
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
    void ask();
    return () => {
      isOver = true;
      next?.();
      document.removeEventListener('visibilitychange', askWhenShown);
      // Switched on again, it starts from nothing.
      setSeen({ vaultPath, agents: NOBODY_SEEN });
    };
  }, [vaultPath, isOn]);

  return isOn && seen.vaultPath === vaultPath ? seen.agents : NOBODY_SEEN;
}
