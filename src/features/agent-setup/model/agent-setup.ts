import type { AcpCheck } from '@/shared/lib/agent-chat/acp-check';
import type { SignInWay } from '@/shared/lib/agent-chat/sign-in-way';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

/**
 * Bridge to `src-tauri/crates/agent-hosting/src/acp/install/setup/`, which owns the plan and the install: Rust decides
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

/** Rust's `CurrentLogin`: whether a chat started now is signed in. `computer`: this computer has a sign-in of its own, and Atlas's folder may hold one beside it (`removes.signIn`). */
export type SetupSignIn = 'signed-out' | 'app' | 'computer';

/**
 * Rust's `RuntimeFact`: `update` is a Node.js of Atlas's own from before its pin moved, `unusable` one of the
 * person's that the agents cannot use. Neither counts.
 */
export type SetupRuntime = 'found' | 'missing' | 'update' | 'unusable';

/** 1:1 with Rust's `PlanView`. */
export interface SetupPlan {
  runtimeId: string;
  facts: {
    program: boolean;
    runtime: SetupRuntime;
    signIn: SetupSignIn;
    atlasInstalled: boolean;
    /** What Remove would take now. `unknown`: the keychain does not say whether it holds a sign-in. */
    removes: { program: boolean; node: boolean; signIn: 'app' | 'none' | 'unknown' };
    /** A past chat's file is on this computer. */
    pastChats: boolean;
  };
  /** The address the chats are signed in as, from the tool's own answer; absent where it named none. */
  chatAddress?: string | null;
  steps: SetupStep[];
  downloadBytes: number | null;
  diskBytes: number | null;
  running: boolean;
  /** A browser sign-in waits for the person, whichever press started it. */
  signingIn: boolean;
  /** The last event of the install that runs now. */
  progress?: SetupProgressEvent | null;
  /** Why the last Install ended, if it failed and none has started since. */
  lastFailure: SetupError | null;
}

/** `null` outside the app or for a runtime Atlas does not set up. */
export async function setupPlan(runtimeId: string): Promise<SetupPlan | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<SetupPlan>('acp_setup_plan', { runtimeId });
}

/** One event of the setup's run, as `emit_setup_progress` in `src-tauri/crates/agent-hosting/src/acp/runtime.rs` sends it. */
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

/** Resolves when the install ends; rejects with a `SetupError`. */
export async function runSetup(runtimeId: string, shown: readonly string[]): Promise<void> {
  const invoke = nativeInvoke();
  if (!invoke) throw new Error('unsupported');
  await invoke<null>('acp_setup_run', { runtimeId, shown });
}

export async function stopSetup(runtimeId: string): Promise<void> {
  await nativeInvoke()?.('acp_setup_stop', { runtimeId });
}

/**
 * The app folder's browser sign-in; rejects when it ends without signing in. Resolves to false when it
 * ended well and `claude`, asked at once, still says signed out; no answer from it is not that.
 */
export async function signInForTheApp(runtimeId: string, way: SignInWay): Promise<boolean> {
  const invoke = nativeInvoke();
  if (!invoke) throw new Error('unsupported');
  const checks = await invoke<AcpCheck[]>('acp_repair', { runtimeId, checkId: 'login', way });
  return !checks.some((check) => check.id === 'login' && check.state === 'problem');
}

/** Rust's `SignInState`: `ended` when no attempt runs and Atlas's folder is not signed in; `unknown` when none runs and `claude` gave no answer. */
export type SignInState = 'signedIn' | 'waiting' | 'ended' | 'unknown';

/** Where a sign-in for Atlas's own folder stands; the terminal's sign-in never answers for it. */
export async function signInState(runtimeId: string): Promise<SignInState> {
  return (await nativeInvoke()?.<SignInState>('acp_setup_signed_in', { runtimeId })) ?? 'ended';
}

export async function stopSignIn(): Promise<void> {
  await nativeInvoke()?.('acp_setup_stop_sign_in');
}

/** Rust's `Removed`. */
export interface RemovedSetup {
  /** Why Atlas's Node.js, or an older copy of it, stayed. */
  nodeKept: { because: 'anotherAgent'; runtimeId: string } | { because: 'inUse' } | null;
  chatsEnded: boolean;
  /** Set here, never by Rust: only the sign-in went, and whether chats are signed out now. */
  signedOut?: 'done' | 'computer' | 'unknown';
}

export async function removeSetup(runtimeId: string): Promise<RemovedSetup> {
  const invoke = nativeInvoke();
  if (!invoke) throw new Error('unsupported');
  return invoke<RemovedSetup>('acp_setup_remove', { runtimeId });
}

/** Ends the sign-in of Atlas's own folder and the open chats on it; programs, past chats and the terminal's sign-in stay. Rust then asks again, since the computer may be signed in some other way. */
export async function signOutOfTheApp(runtimeId: string): Promise<RemovedSetup> {
  const invoke = nativeInvoke();
  if (!invoke) throw new Error('unsupported');
  const checks = await invoke<AcpCheck[]>('acp_reset_connection', { runtimeId });
  const login = checks.find((check) => check.id === 'login')?.state;
  return { nodeKept: null, chatsEnded: false, signedOut: login === 'problem' ? 'done' : login === 'ok' ? 'computer' : 'unknown' };
}

/** Whose answer stopped a download: Node.js's own site, or the npm registry this computer uses. */
export type SetupServer = 'nodejs' | 'npm';

/** 1:1 with Rust's `InstallError`: the reason the card words, and the program's own words for Details. */
export type SetupError = { detail: string | null } & (
  | { code: 'unsupported' | 'planChanged' | 'stopped' | 'diskFull' | 'noPermission' | 'installFailed' }
  | { code: 'noRoom'; need: number; free: number; disk: 'app' | 'npm-cache' }
  | { code: 'offline' | 'notFound' | 'timedOut' | 'dropped' | 'certificate' | 'proxy' | 'hashMismatch'; server: SetupServer }
  | { code: 'refused'; server: SetupServer; status: number }
  | { code: 'doesNotStart'; program: 'node' | 'cli' }
);

/** Reads what a call rejected with; anything but Rust's `InstallError` is an install failure that keeps it whole. */
export function setupErrorOf(error: unknown): SetupError {
  if (typeof error === 'object' && error !== null && 'code' in error && 'detail' in error) return error as SetupError;
  return { code: 'installFailed', detail: error instanceof Error ? error.message : String(error) };
}

/** Whole megabytes, or gigabytes past 1 GB, as the card and sheet state sizes. */
export function sizeLabel(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(mb))} MB`;
}
