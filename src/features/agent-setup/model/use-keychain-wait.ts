import { useEffect, useState } from 'react';

import { hostPlatform } from '@/shared/lib/desktop-shell/shared-keyring';
import { deadline } from '@/shared/lib/scheduling/delays';

/** A deletion the keychain allows is over well within this. */
export const KEYCHAIN_WAIT_MS = 2_000;

/** `active`: a press that deletes a sign-in from the keychain runs. True once macOS is likely asking for the password. */
export function useKeychainWait(active: boolean): boolean {
  const [long, setLong] = useState(false);
  const watching = active && /^mac/i.test(hostPlatform());
  useEffect(() => {
    if (!watching) return undefined;
    const cancel = deadline(() => setLong(true), KEYCHAIN_WAIT_MS);
    return () => {
      cancel();
      setLong(false);
    };
  }, [watching]);
  return watching && long;
}
