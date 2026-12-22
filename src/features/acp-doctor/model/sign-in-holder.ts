import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

/** Whose sign-in a chat started now would use: the terminal's, or Atlas's own, which is also the one to make when there is none. */
export type SignInHolder = 'atlas' | 'terminal';

/** Rust's `acp_setup_plan` reads it and changes nothing; null when it cannot say. */
export async function signInHolder(runtimeId: string): Promise<SignInHolder | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  const plan = await invoke<{ facts?: { signIn?: string } } | null>('acp_setup_plan', { runtimeId }).catch(() => null);
  switch (plan?.facts?.signIn) {
    case 'terminal':
      return 'terminal';
    case 'app':
    case 'signed-out':
      return 'atlas';
    default:
      return null;
  }
}
