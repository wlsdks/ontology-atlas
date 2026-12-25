import { agentDisplayName } from '@/shared/lib/agent-activity/agent-display-name';

/** Rust's `NotCleared` (`src-tauri/crates/agent-hosting/src/acp/clearing.rs`): why Remove or Reconnect did not finish. */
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

/** Stopped after it had begun to delete, so what was found before may be gone. */
export function beganDeleting(error: ClearingError): boolean {
  return error.code === 'leftBehind' || error.code === 'signInKept' || error.code === 'failed';
}

/** The program being installed; Claude's runtime id names its adapter. */
export function installedProgramName(runtimeId: string): string {
  return agentDisplayName(runtimeId === 'claude-acp' ? 'claude-code' : runtimeId) ?? runtimeId;
}

/** A sign-in that Atlas did not start, because an older one is still stored where the new one goes (Rust's `NotRemoved`). */
export function keptAnOlderSignIn(raw: unknown): boolean {
  return (raw instanceof Error ? raw.message : String(raw)).includes('sign-in-kept:');
}
