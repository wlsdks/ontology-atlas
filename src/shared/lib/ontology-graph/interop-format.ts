/** Node identity outside the vault is `urn:uuid:<uid>`, so renaming a slug mints no new identity. */

const INTEROP_URN_BASE = 'urn:uuid';
const NODE_UID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function nodeUrn(uid: string): string {
  if (!NODE_UID_RE.test(uid)) {
    throw new Error('Interop URN requires a valid lowercase UUIDv4 `uid`.');
  }
  return `${INTEROP_URN_BASE}:${uid}`;
}
