import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';
import { failureCopy, type FailureLookup, type FailureReading } from '@/shared/lib/failures/failure-code';
import type { TurnErrorCode } from '@/shared/lib/llm-connection/agent-turn-protocol';

/** The error card's copy key for each runner error code (`error.<key>.title`, `.hint`). */
export const ERROR_COPY_KEY: Record<TurnErrorCode, string> = {
  'network-failed': 'networkFailed',
  'timed-out': 'timedOut',
  'rate-limited': 'rateLimited',
  rejected: 'rejected',
  'audit-blocked': 'auditBlocked',
  'cloud-model': 'cloudModel',
  'cloud-model-unconfirmed': 'cloudModelUnconfirmed',
  'provider-refused': 'providerRefused',
  failed: 'failed',
};

export function isTurnErrorCode(code: string): code is TurnErrorCode {
  return Object.hasOwn(ERROR_COPY_KEY, code);
}

/** A key the provider refused or a model that runs elsewhere is repaired in Agent setup › Models; the rest by asking again. */
export function errorRepair(code: TurnErrorCode): 'openModels' | 'askAgain' {
  return code === 'rejected' || code === 'cloud-model' ? 'openModels' : 'askAgain';
}

/**
 * The provider's own sentence a failed turn's notice carries after the panel's sentence, in
 * brackets (`foldTurnEvent`); null when the notice is the panel's sentence alone.
 */
export function providerDetailOf(noticeText: string, sentence: string): string | null {
  if (!noticeText.startsWith(`${sentence} (`) || !noticeText.endsWith(')')) return null;
  return noticeText.slice(sentence.length + 2, -1) || null;
}

/**
 * A turn that failed on a code the `failures` catalogue knows (`agent-turn-running`,
 * `request-too-large`) says that sentence in the hint's place; any other keeps the card's own.
 * Only a real code counts: a model service's own words that happen to match an OS signature
 * (`open /Users/me/x.gguf: no such file or directory`) are not Atlas's file failure.
 */
export function knownTurnFailure(code: TurnErrorCode, detail: string | null, lookup: FailureLookup): FailureReading | null {
  if (code !== 'failed' || detail === null) return null;
  const sent = parseNativeError(detail).code;
  if (sent === null) return null;
  const read = failureCopy(detail, '', lookup);
  return read.code === sent ? read : null;
}
