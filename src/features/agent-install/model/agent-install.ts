import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

export async function agentInstallPlan(runtimeId: string): Promise<string | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<string | null>('acp_install_plan', { runtimeId });
}

/** Touches neither global npm nor the system PATH; the version is pinned. */
export async function installAgentCli(runtimeId: string): Promise<void> {
  await nativeInvoke()?.('acp_install_cli', { runtimeId });
}

export async function nodeInstallPlan(): Promise<string | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<string | null>('acp_node_plan');
}

export async function installManagedNode(runtimeId: string): Promise<void> {
  await nativeInvoke()?.('acp_install_node', { runtimeId });
}

/** 1:1 with Rust's `AgentInstallProgress`. */
export interface AgentInstallProgress {
  runtimeId: string;
  job: 'node' | 'cli';
  stage:
    | 'downloading'
    | 'verifying'
    | 'extracting'
    | 'installing'
    | 'done'
    | 'failed';
  /** Null when unknown, and then the screen draws no percentage. */
  received: number | null;
  total: number | null;
  note: string | null;
  /** Epoch ms when this state arose, so stale state is not drawn. */
  at: number;
}

/**
 * How long a held state stays on screen. Without it, yesterday's install shows as just installed.
 * Five minutes covers closing the sheet and coming back without reaching the next session.
 */
export const INSTALL_PROGRESS_FRESH_MS = 5 * 60 * 1000;

export function isInstallProgressFresh(
  progress: Pick<AgentInstallProgress, 'at'>,
  now: number = Date.now(),
): boolean {
  // A clock that went backwards (timezone change, manual adjustment) is not stale.
  const elapsed = now - progress.at;
  return elapsed < 0 || elapsed <= INSTALL_PROGRESS_FRESH_MS;
}

/**
 * @param runtimeId Receives only this tool's progress; `null` receives every tool, for the rail badge.
 */
export async function listenInstallProgress(
  runtimeId: string | null,
  onProgress: (progress: AgentInstallProgress) => void,
): Promise<() => void> {
  if (nativeInvoke() === null) return () => undefined;
  try {
    const { listen } = await import('@tauri-apps/api/event');
    const unlisten = await listen<AgentInstallProgress>('agent-install://progress', (event) => {
      if (!event.payload) return;
      if (runtimeId === null || event.payload.runtimeId === runtimeId) onProgress(event.payload);
    });
    return unlisten;
  } catch {
    // Failing to listen only loses the progress indicator; the install itself still runs.
    return () => undefined;
  }
}

/**
 * Asks Rust for this tool's last progress state, or null. The settings sheet unmounts when closed
 * and `done` is a single event, so a completion while closed is seen only through this call.
 */
export async function lastInstallProgress(
  runtimeId: string,
): Promise<AgentInstallProgress | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  try {
    const last =
      (await invoke<AgentInstallProgress | null>('acp_install_progress', { runtimeId })) ?? null;
    // Stale values are not returned, so screens cannot judge freshness differently.
    return last && isInstallProgressFresh(last) ? last : null;
  } catch {
    // A failed query does not stop the screen.
    return null;
  }
}

const TERMINAL_INSTALL_STAGES = ['done', 'failed'] as const;

export function isTerminalInstallStage(stage: AgentInstallProgress['stage']): boolean {
  return (TERMINAL_INSTALL_STAGES as readonly string[]).includes(stage);
}
