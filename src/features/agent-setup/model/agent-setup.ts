import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

/**
 * Bridge to `src-tauri/src/acp/install/setup/`, which owns the plan and the install: Rust decides
 * what is missing, what each step runs and in which order, and returns codes the screen words.
 * App-only: a browser has no `nativeInvoke`, so every call answers "unsupported" or nothing.
 */

export type SetupStepKind = 'node' | 'cli' | 'connector' | 'sign-in';

/** 1:1 with Rust's `StepView`. */
export interface SetupStep {
  kind: SetupStepKind;
  version: string | null;
  size: { download: number; disk: number } | null;
  /** Exactly what Install runs for this step, one line per action. */
  commands: string[];
}

/** 1:1 with Rust's `PlanView`. */
export interface SetupPlan {
  runtimeId: string;
  facts: { program: boolean; runtime: boolean; signedIn: boolean; atlasInstalled: boolean };
  steps: SetupStep[];
  downloadBytes: number | null;
  diskBytes: number | null;
  running: boolean;
}

/** `null` outside the app or for a runtime Atlas does not set up. */
export async function setupPlan(runtimeId: string): Promise<SetupPlan | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<SetupPlan>('acp_setup_plan', { runtimeId });
}

/** One event of the setup's run, as `emit_setup_progress` in `src-tauri/src/acp/runtime.rs` sends it. */
export interface SetupProgressEvent {
  runtimeId: string;
  job: string;
  received: number | null;
  total: number | null;
  step: number | null;
  steps: number | null;
  stepKind: 'node' | 'cli' | 'connector' | null;
}

/** Follows this agent's setup run; outside the app there is none to follow. */
export async function listenSetupProgress(
  runtimeId: string,
  onProgress: (progress: SetupProgressEvent) => void,
): Promise<() => void> {
  if (nativeInvoke() === null) return () => undefined;
  const { listen } = await import('@tauri-apps/api/event');
  return listen<SetupProgressEvent>('acp-install://progress', (event) => {
    if (event.payload?.runtimeId === runtimeId && event.payload.job === 'setup') onProgress(event.payload);
  });
}

/** Every line the sheet showed, in order; Rust refuses a run whose plan no longer matches them. */
export function shownLines(plan: SetupPlan): string[] {
  return plan.steps.flatMap((step) => step.commands);
}

/** Resolves when the install ends; rejects with a Rust code (`offline:<bytes>`, `network`, …). */
export async function runSetup(runtimeId: string, shown: readonly string[]): Promise<void> {
  const invoke = nativeInvoke();
  if (!invoke) throw new Error('unsupported');
  await invoke<null>('acp_setup_run', { runtimeId, shown });
}

export async function stopSetup(runtimeId: string): Promise<void> {
  await nativeInvoke()?.('acp_setup_stop', { runtimeId });
}

/** The app folder's browser sign-in; resolves when it succeeds, rejects when it ends otherwise. */
export async function signInForTheApp(runtimeId: string): Promise<void> {
  const invoke = nativeInvoke();
  if (!invoke) throw new Error('unsupported');
  await invoke('acp_repair', { runtimeId, checkId: 'login' });
}

export async function stopSignIn(): Promise<void> {
  await nativeInvoke()?.('acp_setup_stop_sign_in');
}

export async function removeSetup(runtimeId: string): Promise<void> {
  const invoke = nativeInvoke();
  if (!invoke) throw new Error('unsupported');
  await invoke<null>('acp_setup_remove', { runtimeId });
}

/** A failed run, in the screen's terms. */
export type SetupError =
  | { code: 'offline'; size: number }
  | { code: 'disk'; size: number; free: number }
  | { code: 'hashMismatch' | 'network' | 'unsupported' | 'stopped' | 'planChanged' }
  | { code: 'installFailed'; reason: string };

/** Reads a Rust code; anything unknown is an install failure that names what Rust said. */
export function setupErrorOf(error: unknown): SetupError {
  const raw = typeof error === 'string' ? error : error instanceof Error ? error.message : String(error);
  const [code, ...rest] = raw.split(':');
  switch (code) {
    case 'offline':
      return { code: 'offline', size: Number(rest[0]) || 0 };
    case 'disk':
      return { code: 'disk', size: Number(rest[0]) || 0, free: Number(rest[1]) || 0 };
    case 'hash-mismatch':
      return { code: 'hashMismatch' };
    case 'network':
      return { code: 'network' };
    case 'unsupported':
      return { code: 'unsupported' };
    case 'stopped':
      return { code: 'stopped' };
    case 'plan-changed':
      return { code: 'planChanged' };
    case 'install-failed':
      return { code: 'installFailed', reason: rest.join(':') || raw };
    default:
      return { code: 'installFailed', reason: raw };
  }
}

/** Whole megabytes, or gigabytes past 1 GB, as the card and sheet state sizes. */
export function sizeLabel(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(mb))} MB`;
}
