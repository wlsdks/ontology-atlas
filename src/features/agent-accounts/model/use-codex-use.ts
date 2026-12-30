import { useEffect, useState } from 'react';

import { limitLevel, type LimitLevel } from '@/entities/agent-usage';
import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';
import type { CodexLimit, CodexUse } from '@/shared/contract/codex-plan';
import { detectAgentRuntimes } from '@/shared/lib/agent-chat/agent-runtimes';
import { call } from '@/shared/lib/atlas-client/call';
import { staysAfterClosing } from '@/shared/lib/desktop-shell/stays-after-closing';
import { planUsePreference } from '@/shared/lib/preferences/plan-use-preference';

import { isOldReading } from './time-passed';

const CODEX_RUNTIME = AGENT_PROGRAMS.find(({ command }) => command === 'codex')!.id;

export interface CodexUsedLimit {
  lasts: CodexLimit['lasts'];
  percent: number;
  level: LimitLevel;
  /** Null where Codex named no time. */
  resetsAt: number | null;
}

export type ShownCodexUse =
  | { is: 'figures'; limits: CodexUsedLimit[]; readAt: number; isOld: boolean }
  /** It is asked for the first time, which takes a second or three. */
  | { is: 'asking' }
  /** It answered with no figure, as where it is not signed in with a plan, or did not answer. */
  | { is: 'notGiven' };

const isOnThisComputer = async () => {
  // eslint-disable-next-line no-restricted-syntax -- it only gives the row a place while Codex is asked, whose answer places it too
  const runtimes = await detectAgentRuntimes().catch(() => null);
  return runtimes?.some(({ id, cliPath }) => id === CODEX_RUNTIME && cliPath !== null) ?? false;
};

function figuresOf({ limits, readAt }: CodexUse, nowMs: number): ShownCodexUse {
  const read = Date.parse(readAt);
  const shown = limits.map(({ lasts, percent, resetsAt }) => ({ lasts, percent, level: limitLevel(percent), resetsAt: resetsAt === null ? null : Date.parse(resetsAt) }));
  // The figure of a limit that began anew since is of the one before.
  const running = shown.filter(({ resetsAt }) => resetsAt === null || resetsAt > nowMs);
  return running.length === 0 ? { is: 'notGiven' } : { is: 'figures', limits: running, readAt: read, isOld: isOldReading(read, nowMs) };
}

/**
 * How much of its plan Codex has used, asked only while a person looks: Codex then asks its maker, and Rust lets it
 * once a minute at most. Null where Codex is not here, or the person switched the reading off.
 */
export function useCodexUse(isLookedAt: boolean, nowMs: number): ShownCodexUse | null {
  const isOn = planUsePreference.use() && staysAfterClosing();
  const [isHere, setIsHere] = useState(false);
  const [told, setTold] = useState<CodexUse | null>(null);
  const [hasAnswered, setHasAnswered] = useState(false);
  const asks = isLookedAt && isOn;
  useEffect(() => {
    if (!asks) return undefined;
    let isGone = false;
    const take = async (isAsked: boolean) => {
      const reply = await call('codex_plan_use', { asks: isAsked });
      // What it said before stands, with its age, where nothing came back.
      if (!isGone && reply.kind === 'ok') setTold(reply.value);
    };
    void isOnThisComputer().then((isFound) => void (isGone || setIsHere(isFound)));
    // A panel that closed meanwhile asks nothing.
    void take(false).then(() => (isGone ? undefined : take(true))).then(() => void (isGone || setHasAnswered(true)));
    return () => {
      isGone = true;
    };
  }, [asks, nowMs]);
  if (!isOn) return null;
  if (told) return figuresOf(told, nowMs);
  if (!isHere) return null;
  return { is: hasAnswered ? 'notGiven' : 'asking' };
}
