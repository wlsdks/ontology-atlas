import type { OpenVaultRevision } from '@/features/vault-ontology';
import { codedFailure } from '@/shared/lib/failures/failure-code';
import { askOnSnapshot } from '@/shared/lib/open-vault/ask-on-snapshot';
import type { DeskProgress, QuestionDeskReply, QuestionDeskRequest } from '@/shared/lib/open-vault/open-vault-protocol';
import { replyIsCurrent } from '@/shared/lib/open-vault/reply-is-current';
import { nextRequestNumber } from '@/shared/lib/open-vault/request-number';
import { askOpenVaultQuestionDesk } from '@/shared/lib/open-vault/tauri-open-vault';

/**
 * Asks Rust's question desk on `revision`: a read alone when `request` has no question, numbered
 * as `desk-read`, else the question, numbered as `desk`, so the read beside search by meaning and
 * the question after it never cancel each other. A reply a newer request of its kind outdated
 * rejects as `cancelled`.
 */
export function askQuestionDesk(
  revision: OpenVaultRevision,
  request: Omit<QuestionDeskRequest, 'stamp'>,
  onProgress: (progress: DeskProgress) => void,
): Promise<QuestionDeskReply> {
  return askOnSnapshot(revision, async (identity) => {
    const number = nextRequestNumber(request.question === undefined ? 'desk-read' : 'desk');
    const reply = await askOpenVaultQuestionDesk({ ...request, stamp: { ...identity, request: number } }, onProgress);
    if (!replyIsCurrent(identity, number, reply.stamp)) throw codedFailure('cancelled');
    return reply;
  });
}
