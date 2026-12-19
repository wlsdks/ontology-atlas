import { codedFailure } from '@/shared/lib/failures/failure-code';

import type { OpenVaultIdentity } from './open-vault-protocol';
import { NOTES_PER_QUESTION_MAX } from './validation-protocol';

/**
 * The answers about every one of `slugs`, in their order, asked at most `NOTES_PER_QUESTION_MAX` at a
 * time and one part after another, so one long list holds one thread and other questions pass it.
 * `askFolder` gives each part the folder as it is held then; rejects with `stale-open` once that is
 * another folder than the first part was answered from, whose notes may carry the same slugs.
 */
export async function askInParts<Answer>(
  slugs: readonly string[],
  askFolder: <Value>(ask: (at: OpenVaultIdentity) => Promise<Value>) => Promise<Value>,
  ask: (at: OpenVaultIdentity, part: string[]) => Promise<readonly Answer[]>,
): Promise<Answer[]> {
  const answers: Answer[] = [];
  let openId: number | null = null;
  for (let start = 0; start < slugs.length; start += NOTES_PER_QUESTION_MAX) {
    const part = await askFolder((at) => {
      openId ??= at.openId;
      if (at.openId !== openId) throw codedFailure('stale-open');
      return ask(at, slugs.slice(start, start + NOTES_PER_QUESTION_MAX));
    });
    answers.push(...part);
  }
  return answers;
}
