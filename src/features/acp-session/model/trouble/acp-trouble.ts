import { CANNOT_GO_ON, RUNS_ELSEWHERE } from '../talk/talk-contract';

/** Translates adapter output into one sentence plus a next step. Only known shapes are translated: a plausible mistranslation is worse than the searchable original, which stays folded away. */

type AcpTroubleKind = 'mode' | 'modeInNewChat' | 'keptAllows' | 'limit' | 'auth' | 'install' | 'timeout' | 'launch' | 'network' | 'exited' | 'talkGone' | 'talkElsewhere' | 'talkOpen' | 'talkLost' | 'unknown';

/** The error of a session whose process ended in the middle of an answer. */
export const AGENT_EXITED = 'agent-exited';

/** The error of an agent that did not take the mode Atlas needs; the mode follows. */
export const MODE_FAILED = 'gate-mode-failed:';

/** The same in a chat nothing was said in yet, while every write must ask: only the setting is left to change. */
export const NEW_CHAT_MODE_FAILED = 'new-chat-mode-failed:';

/** Before the code of why a conversation in the terminal did not open. */
export const OPEN_FAILED = 'talk-open:';

/** Before why no agent came to run in a terminal that did open. */
export const NOT_BEGUN = 'not-begun-';

/** Why a conversation in the terminal did not open: as Atlas refused it, or why no agent came to run. */
export function openRefusalOf(raw: string): { is: 'refused'; code: string } | { is: 'not-begun'; why: string } {
  const why = raw.trim().slice(OPEN_FAILED.length);
  return why.startsWith(NOT_BEGUN) ? { is: 'not-begun', why: why.slice(NOT_BEGUN.length) } : { is: 'refused', code: why };
}

const PLAIN_START_FAILURES: ReadonlySet<string> = new Set([
  'unknown', 'talk-open-did-not-start', `${NOT_BEGUN}ended-at-once`, `${NOT_BEGUN}not-heard`,
]);

/** The agent did not come up, and trying again is all there is to do; any other refusal has to say its cause. */
export const isPlainStartFailure = (raw: string): boolean =>
  raw.trim().startsWith(OPEN_FAILED) && PLAIN_START_FAILURES.has(raw.trim().slice(OPEN_FAILED.length));

/** The error of a conversation Atlas can no longer follow. */
export const TALK_LOST = 'talk-lost';

/** Every write must ask, and what a file lets the agent do without asking could not be read, twice. */
export const ALLOWS_UNKNOWN = 'kept-allows-unknown';

export interface AcpTrouble {
  kind: AcpTroubleKind;
  detail: string;
}

// The tool's own plan limit, not the app: retrying cannot work until the hour in the message.
const LIMIT = /rate[_ ]?limit|session limit|usage limit|quota|too many requests|429/i;
// Wording differs per adapter (claude `authentication_failed`, others `Authentication required`).
// `sign-in-needed` is Atlas's own answer: it did not start a chat that has no sign-in.
const AUTH = /sign-in-needed|authentication[_ ]?(failed|required)|oauth|not logged ?in|unauthorized|401/i;
/**
 * An interrupted first download leaves a half-built npx cache. Matches an `_npx/<hex>` path
 * or npm's "could not read package.json". The app self-heals it
 * (`src-tauri/crates/agent-setup/src/launch/npx_cache.rs`), so the next step is a new conversation.
 */
const INSTALL = /_npx[\\/][0-9a-f]{4,16}|could not read package\.json/i;
const TIMEOUT = /acp-timeout|timed? ?out|ETIMEDOUT/i;
const LAUNCH = /ENOENT|command not found|spawn|cli-missing|node-missing|npx-missing|binary-missing/i;
const NETWORK = /ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN|network|fetch failed|offline/i;

/** `diagnostics` are stderr lines and count only for install, where the error string says nothing (`acp session closed`); other kinds would misclassify on a passing word like "network". */
export function readAcpTrouble(raw: string, diagnostics: readonly string[] = []): AcpTrouble {
  const detail = raw.trim();
  const stderrClues = diagnostics.join('\n');
  // The order is the contract: the more specific comes first (an authentication message containing "network" is still
  // authentication). Install precedes launch: for the same ENOENT their next steps differ.
  const kind: AcpTroubleKind = detail === AGENT_EXITED
    ? 'exited'
    : detail.startsWith(MODE_FAILED)
    ? 'mode'
    : detail.startsWith(NEW_CHAT_MODE_FAILED)
    ? 'modeInNewChat'
    : detail === ALLOWS_UNKNOWN
    ? 'keptAllows'
    : detail === TALK_LOST
    ? 'talkLost'
    : detail === `${OPEN_FAILED}${CANNOT_GO_ON}`
    ? 'talkGone'
    : detail === `${OPEN_FAILED}${RUNS_ELSEWHERE}`
    ? 'talkElsewhere'
    : detail.startsWith(OPEN_FAILED)
    ? 'talkOpen'
    : LIMIT.test(detail)
    ? 'limit'
    : AUTH.test(detail)
    ? 'auth'
    : INSTALL.test(detail) || INSTALL.test(stderrClues)
      ? 'install'
      : TIMEOUT.test(detail)
        ? 'timeout'
        : LAUNCH.test(detail)
          ? 'launch'
          : NETWORK.test(detail)
            ? 'network'
            : 'unknown';
  return { kind, detail };
}

/** Atlas did not start the agent, because its folder is not signed in: nothing broke, and the screen asks for the sign-in. */
export function asksForSignIn(raw: string): boolean {
  return /^(?:isolation-failed:)?sign-in-needed\b/.test(raw.trim());
}

/** Whether a retry met the trouble it was meant to end; two unknown ones are the same only in the same words. */
export function isSameTrouble(before: string, after: string): boolean {
  const [first, second] = [readAcpTrouble(before), readAcpTrouble(after)];
  return first.kind === second.kind && (first.kind !== 'unknown' || first.detail === second.detail);
}

// The adapter runs through `npx`, so warnings appear every time; noise is never collected.
const STDERR_NOISE = [
  /^npm (warn|notice)\b/i,
  /^npx:/i,
  /^\s*$/,
  /^[\s.%|/\\\-()0-9]*$/,
];

export function isDiagnosticStderr(line: string): boolean {
  const text = line.trim();
  if (!text) return false;
  return !STDERR_NOISE.some((pattern) => pattern.test(text));
}
