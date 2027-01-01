/** The address of `origin`, as far as a person may see it. */
export interface OriginAddress {
  /** Without what signs in; `null` where that cannot be told from the rest. */
  address: string | null;
  hidesSignIn: boolean;
  /** The open branch sends there, or to no remote yet. */
  isOfBranch: boolean;
}

/** What the form begins with. Over SSH the user that was left out is needed, so a person types the whole. */
export function typeableAddress({ address, hidesSignIn }: OriginAddress): string {
  return address === null || (hidesSignIn && !/^https?:/u.test(address)) ? "" : address;
}
