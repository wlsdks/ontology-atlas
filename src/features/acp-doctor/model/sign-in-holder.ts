import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

/** Whose sign-in a chat started now would use: the terminal's, this whole computer's, or Atlas's own, which is also the one to make when there is none. */
export type SignInHolder = 'atlas' | 'terminal' | 'computer';

/** Rust's `acp_setup_plan` reads it and changes nothing; null outside the app or for a runtime Atlas does not sign in. */
export async function signInHolder(runtimeId: string): Promise<SignInHolder | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  const plan = await invoke<{ facts?: { signIn?: string } } | null>('acp_setup_plan', { runtimeId });
  switch (plan?.facts?.signIn) {
    case 'terminal':
    case 'computer':
      return plan.facts.signIn;
    case 'app':
    case 'signed-out':
      return 'atlas';
    default:
      return null;
  }
}
