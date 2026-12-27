import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';

/** Rust's `NotCleared` (`src-tauri/crates/agent-setup/src/install/clearing.rs`): why a removal did not finish. */
export type ClearingError = { chatsEnded: boolean } & (
  | { code: 'busy'; folder: string }
  | { code: 'installing'; runtimeId: string }
  | { code: 'chatStillRunning'; detail: string }
  | { code: 'signInKept'; by: 'keychain' | 'file' | 'browser'; detail: string }
  | { code: 'leftBehind'; detail: string }
  | { code: 'failed'; detail: string }
  | { code: 'unsupported' }
);

const CODES: ReadonlySet<unknown> = new Set<ClearingError['code']>(['busy', 'installing', 'chatStillRunning', 'signInKept', 'leftBehind', 'failed', 'unsupported']);

/** Whatever else arrives, such as a command that is not there, is a press that did not finish. */
export function clearingErrorOf(raw: unknown): ClearingError {
  if (typeof raw === 'object' && raw !== null && 'code' in raw && CODES.has(raw.code)) return raw as ClearingError;
  return { code: 'failed', chatsEnded: false, detail: raw instanceof Error ? raw.message : String(raw) };
}

/** Refused before anything was touched, so what stood before still stands. */
export function isRefusal(error: ClearingError): error is Extract<ClearingError, { code: 'busy' | 'installing' }> {
  return error.code === 'busy' || error.code === 'installing';
}

export function installedProgramName(runtimeId: string): string {
  return AGENT_PROGRAMS.find(({ id }) => id === runtimeId)?.name ?? runtimeId;
}
