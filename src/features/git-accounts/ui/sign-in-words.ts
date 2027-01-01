import type { AccountSignIn } from '@/shared/lib/git/accounts';

/** The words of `atlasGit.account` for how an account signs in. */
export const signInKey = (by: AccountSignIn['kind']) => (by === 'key' ? 'wayKey' : by === 'saved' ? 'waySaved' : 'wayDefault');
