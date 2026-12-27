import type { AcpCheck } from '@/shared/lib/agent-chat/acp-check';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

/** What Rust's `PlanView` says of the things an earlier Atlas installed or keeps for an agent. */
export interface SetupPlan {
  facts: {
    program: boolean;
    /** Who a chat started now is signed in through. */
    signIn: 'signed-out' | 'app' | 'computer';
    atlasInstalled: boolean;
    /** What Remove would take now. `unknown`: the keychain does not say whether it holds a sign-in. */
    removes: { program: boolean; node: boolean; signIn: 'app' | 'none' | 'unknown' };
  };
}

/** Rust's `Removed`. */
export interface RemovedSetup {
  /** Why Atlas's Node.js, or an older copy of it, stayed. */
  nodeKept: { because: 'anotherAgent'; runtimeId: string } | { because: 'inUse' } | null;
  chatsEnded: boolean;
  /** Set here, never by Rust: only the sign-in went, and whether the computer is signed in without it. */
  signedOut?: 'done' | 'computer' | 'unknown';
}

/** `null` outside the app. */
export async function setupPlan(runtimeId: string): Promise<SetupPlan | null> {
  return (await nativeInvoke()?.<SetupPlan>('acp_setup_plan', { runtimeId })) ?? null;
}

export async function removeSetup(runtimeId: string): Promise<RemovedSetup> {
  const invoke = nativeInvoke();
  if (!invoke) throw new Error('unsupported');
  return invoke<RemovedSetup>('acp_setup_remove', { runtimeId });
}

/** Deletes the sign-in of Atlas's own folder; programs, past chats and the terminal's sign-in stay. */
export async function removeSignIn(runtimeId: string): Promise<RemovedSetup> {
  const invoke = nativeInvoke();
  if (!invoke) throw new Error('unsupported');
  const checks = await invoke<AcpCheck[]>('acp_reset_connection', { runtimeId });
  const login = checks.find((check) => check.id === 'login')?.state;
  return { nodeKept: null, chatsEnded: false, signedOut: login === 'problem' ? 'done' : login === 'ok' ? 'computer' : 'unknown' };
}
