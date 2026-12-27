import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

/** What Rust's `KeptSetup` says of the things an earlier Atlas installed or keeps for an agent. */
export interface SetupPlan {
  facts: {
    program: boolean;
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
  /** Set here, never by Rust: only the sign-in went. */
  onlySignIn?: true;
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
  return { ...await invoke<RemovedSetup>('acp_reset_connection', { runtimeId }), onlySignIn: true };
}
