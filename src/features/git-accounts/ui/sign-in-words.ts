import type { AccountSignIn, GitAccountRow } from '@/shared/lib/git/accounts';

/** The words of `atlasGit.account` for how an account signs in. */
export const signInKey = (by: AccountSignIn['kind']) => (by === 'key' ? 'wayKey' : by === 'saved' ? 'waySaved' : 'wayDefault');

/** Whose commits it makes, and that nobody typed it where a repository had it. */
export const personKey = ({ fromRepository }: GitAccountRow) => (fromRepository ? 'personFromRepository' : 'person');
