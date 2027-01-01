import type { AccountSignIn, GitAccountRow, GitAccountTyped, SignInTyped } from '@/shared/lib/git/accounts';

/** Where a mailbox says nothing of whose work it is for. */
const SHARED_MAIL_HOSTS = new Set([
  '163.com', 'daum.net', 'fastmail.com', 'gmail.com', 'googlemail.com', 'hanmail.net', 'hey.com', 'hotmail.com', 'icloud.com', 'kakao.com', 'live.com', 'mac.com', 'me.com', 'msn.com', 'naver.com', 'outlook.com',
  'pm.me', 'proton.me', 'protonmail.com', 'qq.com', 'users.noreply.github.com', 'yahoo.com', 'yahoo.co.jp', 'yandex.ru',
]);

/** An account as it is typed. `null`: the person left it as it was filled in. */
export interface AccountDraft {
  id: string | null;
  email: string;
  name: string | null;
  label: string | null;
  by: AccountSignIn['kind'];
  keyPath: string | null;
  user: string;
  host: string | null;
  /** The SSH address, where the repository needs one for a key. */
  address: string;
  /** Every field stands, not only the email. */
  isWhole: boolean;
}

export const NEW_DRAFT: AccountDraft = { id: null, email: '', name: null, label: null, by: 'computer', keyPath: null, user: '', host: null, address: '', isWhole: false };

export const isDraftTouched = (draft: AccountDraft | null): boolean => draft !== null && (draft.email !== '' || draft.name !== null || draft.label !== null || draft.keyPath !== null || draft.user !== '' || draft.address !== '');

export function draftOf({ id, label, name, email, signsIn }: GitAccountRow): AccountDraft {
  return {
    ...NEW_DRAFT,
    id,
    label,
    name,
    email,
    by: signsIn.kind,
    keyPath: signsIn.kind === 'key' ? signsIn.path : null,
    user: signsIn.kind === 'saved' ? signsIn.user : '',
    host: signsIn.kind === 'saved' ? signsIn.host : null,
    isWhole: true,
  };
}

/** The first word of the domain, or what stands before the @ of a shared mail host. */
export function labelFromEmail(email: string): string {
  const [box = '', domain = ''] = email.trim().split('@');
  if (domain === '') return '';
  if (SHARED_MAIL_HOSTS.has(domain.toLowerCase())) return box;
  const word = domain.split('.')[0] ?? '';
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** What stands in each field: as typed, else as filled in. */
export function wordsOf(draft: AccountDraft, filled: { name: string | null; host: string | null }) {
  return {
    email: draft.email.trim(),
    name: draft.name ?? filled.name ?? '',
    label: draft.label ?? labelFromEmail(draft.email),
    host: draft.host ?? filled.host ?? '',
  };
}

/** What Rust is asked to keep; `null` while a field it needs is empty. */
export function typedOf(draft: AccountDraft, filled: { name: string | null; host: string | null }): GitAccountTyped | null {
  const { email, name, label, host } = wordsOf(draft, filled);
  const by = (): SignInTyped | null => {
    if (draft.by === 'computer') return { kind: 'computer' };
    if (draft.by === 'key') return draft.keyPath === null ? null : { kind: 'key', path: draft.keyPath };
    return draft.user.trim() === '' || host.trim() === '' ? null : { kind: 'saved', user: draft.user, host };
  };
  const signsIn = by();
  if (signsIn === null || email === '' || name.trim() === '' || label.trim() === '') return null;
  return { id: draft.id, label, name, email, signsIn };
}
