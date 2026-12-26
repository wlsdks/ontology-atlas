import type { ConversationShown, Offers, Trouble, Usage, View } from '@/shared/contract/conversations';
import type { UsageReport } from '@/entities/agent-usage';

import { readAdapterNotice } from '../connection/adapter-notice';
import type { AcpSessionStatus } from '../conversation/acp-events';
import type { ReportedPlan } from '../investigation/reported-plan';
import type { AcpSessionChoices } from '../session-choices/acp-session-choices';
import type { AcpSlashCommand } from '../session-choices/slash-commands';
import type { AcpSessionSummary } from '../session-summaries';
import { AGENT_EXITED, ALLOWS_UNKNOWN, isDiagnosticStderr, MODE_FAILED, NEW_CHAT_MODE_FAILED } from '../trouble/acp-trouble';

export function shownStatus({ view: { phase }, notStarted }: ConversationShown): AcpSessionStatus {
  switch (phase.kind) {
    case 'at-rest': return notStarted === null ? 'idle' : 'error';
    case 'starting':
    case 'ready': return phase.kind;
    case 'working': return 'thinking';
    case 'failed': return 'error';
    case 'broken': return phase.trouble.kind === 'program-ended' ? 'exited' : 'error';
  }
}

/** What went wrong, in the words `readAcpTrouble` reads; null while nothing did. */
export function shownError({ view: { phase }, notStarted, notWritten }: ConversationShown): string | null {
  if (phase.kind === 'at-rest') return notStarted;
  if (phase.kind !== 'failed' && phase.kind !== 'broken') return null;
  return phase.trouble.kind === 'not-written' ? notWritten ?? 'acp-send-failed' : wordsOf(phase.trouble);
}

function wordsOf(trouble: Trouble): string {
  switch (trouble.kind) {
    case 'refused': return JSON.stringify(trouble.error);
    case 'timed-out': return 'acp-timeout';
    case 'not-written': return 'acp-send-failed';
    case 'unnamed': return 'session/new response missing sessionId';
    case 'program-ended': return AGENT_EXITED;
    case 'allows-unknown': return ALLOWS_UNKNOWN;
    case 'mode-not-taken': return `${trouble.advice === 'change-the-setting' ? NEW_CHAT_MODE_FAILED : MODE_FAILED}${trouble.mode ?? ''}`;
  }
}

/** What the program said beside the conversation, for the panel to unfold under an error. */
export function shownDiagnostics({ notWritten, notice, beside }: ConversationShown): readonly string[] {
  const said = notice !== null && ['other', 'first-run-download'].includes(readAdapterNotice(notice).kind) ? [notice] : [];
  return [...(notWritten === null ? [] : [notWritten]), ...said, ...beside.filter(isDiagnosticStderr)];
}

/** How far a first download of the program is while the conversation opens. */
export function shownDownload({ view, notice }: ConversationShown): { mb: number | null } | null {
  if (notice === null || view.phase.kind !== 'starting') return null;
  const said = readAdapterNotice(notice);
  if (said.kind === 'download-progress') return { mb: said.megabytes };
  return said.kind === 'first-run-download' ? { mb: null } : null;
}

export function shownChoices(offers: Offers, model: string | null, mode: string | null): AcpSessionChoices {
  return {
    models: offers.models,
    currentModelId: model,
    modes: offers.modes,
    currentModeId: mode,
    unverifiedModeIds: offers.uncheckedModes,
    droppedModeCount: offers.unnamedModes,
  };
}

export const shownCommands = ({ commands }: View): AcpSlashCommand[] =>
  commands.map(({ name, description }) => ({ name, description: description ?? '' }));

export const shownPlan = ({ plan }: View): ReportedPlan | null =>
  plan && { total: plan.total, done: plan.done, replanned: plan.steps === 'replanned' };

export const shownSessions = ({ past }: View, cwd: string): AcpSessionSummary[] =>
  past.kind === 'listed' ? past.conversations.map(({ session, title, updatedAt }) => ({ sessionId: session, cwd, title, updatedAt })) : [];

export function usageReport(sessionId: string, { context, cost, limits }: Usage): UsageReport {
  const window = (use: Usage['limits']['week']) => use && { usedFraction: use.usedFraction, resetsAtMs: Date.parse(use.resetsAt) };
  const [fiveHour, weekly] = [window(limits.fiveHours), window(limits.week)];
  return { sessionId, context, cost, limits: { ...(fiveHour ? { fiveHour } : {}), ...(weekly ? { weekly } : {}) } };
}
