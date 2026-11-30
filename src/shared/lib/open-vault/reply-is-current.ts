import type { OpenVaultIdentity, RequestStamp } from './open-vault-protocol';

/**
 * Whether a layout or search reply may be shown: it belongs to this window's open, was asked on
 * its current revision or a later one, and answers the newest request of its kind. Rust cancels
 * outdated jobs too, but a reply already on its way can still arrive after a newer request.
 */
export function replyIsCurrent(open: OpenVaultIdentity, newestRequest: number, reply: RequestStamp): boolean {
  return reply.openId === open.openId && reply.revision >= open.revision && reply.request >= newestRequest;
}
