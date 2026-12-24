import { parseNativeError } from '../desktop-shell/native-error';
import { hostPlatform } from '../desktop-shell/shared-keyring';

/**
 * A failure reaches a person as a code, never as the developer's English: a thrown string cannot be
 * translated, so the thrower mints a code and the `failures` catalogue owns the sentence, whether
 * Rust or TypeScript minted it. OS text is matched against the signature tables below, which
 * `classify-vault-access-error.ts` also reads. With no code the screen shows its own sentence.
 */

/** A code's sentence in the reader's language, or nothing when the catalogue has none. */
export type FailureLookup = (code: string) => string | undefined;

/**
 * What a screen shows for a failure. `sentence` is the only part that may reach the page body;
 * `detail` (the machine's English) belongs in a `data-*` attribute, the console, or a Details fold.
 */
export interface FailureCopy {
  sentence: string;
  detail: string | null;
}

/** A read failure: also the code whose sentence it is, null when the screen's own sentence shows. */
export interface FailureReading extends FailureCopy {
  code: string | null;
}

/**
 * As `std::io::Error::to_string()` and the browser render them. `EPERM` (macOS TCC) and `EACCES`
 * reach a person the same way with the same remedy, so they share one code.
 */
export const PERMISSION_DENIED_SIGNATURES = [
  'operation not permitted',
  'permission denied',
  'os error 1)',
  'os error 13)',
] as const;

/** The browser's `NotFoundError` and Rust's `os error 2` word the same fact differently. */
export const MISSING_TARGET_SIGNATURES: readonly string[] = [
  'notfounderror',
  'no such file or directory',
  'os error 2)',
  'could not be found',
  // A missing folder on the way, which Windows words in its own language. Elsewhere 3 is "no such process".
  ...(/^win/i.test(hostPlatform()) ? ['os error 3)'] : []),
];

const ALREADY_EXISTS_SIGNATURES = [
  'already exists',
  'file exists',
  'os error 17)',
] as const;

/** Rust's `fs::read_to_string` refusing bytes that are not UTF-8, on every platform. */
const NOT_UTF8_SIGNATURES = ['did not contain valid utf-8'] as const;

/** `detail` is machine fact only (a path, an OS error) and stays English; prose would be untranslatable. */
export class CodedFailure extends Error {
  readonly code: string;
  readonly detail: string | null;

  constructor(code: string, detail?: string | null) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'CodedFailure';
    this.code = code;
    this.detail = detail && detail.trim() ? detail.trim() : null;
  }
}

/** Mint a failure the screen can translate. Prefer this over `throw new Error('sentence')`. */
export function codedFailure(code: string, detail?: string | null): CodedFailure {
  return new CodedFailure(code, detail);
}

function textOf(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return `${error.name} ${error.message}`;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return '';
}

function matches(text: string, signatures: readonly string[]): boolean {
  const lowered = text.toLowerCase();
  return signatures.some((signature) => lowered.includes(signature));
}

function signatureCodeOf(error: unknown): string | null {
  const text = textOf(error);
  if (!text) return null;
  if (matches(text, PERMISSION_DENIED_SIGNATURES)) return 'permission-denied';
  if (matches(text, MISSING_TARGET_SIGNATURES)) return 'target-missing';
  if (matches(text, ALREADY_EXISTS_SIGNATURES)) return 'already-exists';
  if (matches(text, NOT_UTF8_SIGNATURES)) return 'not-utf8';
  return null;
}

/**
 * The code this failure should be translated by, or `null` when nothing recognised it.
 *
 * A bare kebab-case string is accepted and returned as-is so a hook can hand a code it
 * already stored (`actionError`) to the same lookup a raw rejection goes through.
 */
export function failureCodeOf(error: unknown): string | null {
  if (error instanceof CodedFailure) return error.code;
  if (typeof error === 'string') {
    const { code, raw } = parseNativeError(error);
    if (code !== null && code === raw) return code;
  }
  return signatureCodeOf(error);
}

/**
 * Whose words a failure with no known code carries. `atlas`: Atlas itself touched a file, so the
 * operating system's wording names what happened to it. `other-program`: Git, npm, an agent, a model
 * runner, or a stored run line; the same wording there is about a file of theirs (Git's `index.lock':
 * File exists`), so it is not matched.
 */
export type FailureSource = 'atlas' | 'other-program';

/** What `call` answers for an operation that did not happen. It carries no English. */
const isOperationFailure = (error: unknown): error is { code: string } =>
  typeof error === 'object' && error !== null && !(error instanceof Error) && 'code' in error && typeof error.code === 'string';

/**
 * The one reading of a failure: a code the catalogue knows wins over the OS wording its detail
 * quotes; any other failure tries the OS signatures, unless the words are another program's, then
 * takes the screen's own sentence. The input never becomes the sentence.
 */
export function failureCopy(error: unknown, fallback: string, lookup: FailureLookup, source: FailureSource = 'atlas'): FailureReading {
  // `String(null)` would read as the code `null`.
  const parsed = error === null || error === undefined ? { code: null, detail: '' } : parseNativeError(isOperationFailure(error) ? error.code : error);
  const known = parsed.code === null ? undefined : lookup(parsed.code);
  if (parsed.code !== null && known !== undefined) {
    return { sentence: known, code: parsed.code, detail: parsed.detail || null };
  }
  const signature = source === 'atlas' ? signatureCodeOf(error) : null;
  const matched = signature === null ? undefined : lookup(signature);
  const detail = failureDetailOf(error);
  if (signature !== null && matched !== undefined) return { sentence: matched, code: signature, detail };
  return { sentence: fallback, code: null, detail };
}

/**
 * The English fact behind the failure, for a place a developer reads — a `data-*`
 * attribute, the console, a technical-information fold. **Never for the page body.**
 */
export function failureDetailOf(error: unknown): string | null {
  if (error instanceof CodedFailure) return error.detail;
  if (typeof error === 'string') return error.trim() || null;
  if (error instanceof Error) return error.message.trim() || null;
  return null;
}
