import { CANNOT_GO_ON, RUNS_ELSEWHERE } from '../talk/talk-contract';

/** Translates what a program or Atlas said into one sentence plus a next step. Only known shapes are translated: a plausible mistranslation is worse than the searchable original, which stays folded away. */

type TalkTroubleKind = 'limit' | 'auth' | 'model' | 'exited' | 'folderLeft' | 'talkGone' | 'talkElsewhere' | 'talkOpen' | 'talkLost' | 'unknown';

/** The error of a session whose process ended in the middle of an answer. */
export const AGENT_EXITED = 'agent-exited';

/** The error of a turn that Atlas ended, as its folder was taken off the list. */
export const FOLDER_LEFT = 'folder-left-the-list';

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

export interface TalkTrouble {
  kind: TalkTroubleKind;
  detail: string;
}

// The tool's own plan limit, not the app: retrying cannot work until the hour in the message.
const LIMIT = /rate[_ ]?limit|session limit|usage limit|quota|too many requests|429/i;
// Each program words it its own way.
const AUTH = /authentication[_ ]?(failed|required)|oauth|not logged ?in|unauthorized|401/i;
const MODEL = /model does not exist|model[_ ]not[_ ]found|model is not supported/i;

export function readTalkTrouble(raw: string): TalkTrouble {
  const detail = raw.trim();
  const kind: TalkTroubleKind = detail === AGENT_EXITED
    ? 'exited'
    : detail === FOLDER_LEFT
    ? 'folderLeft'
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
    : MODEL.test(detail)
    ? 'model'
    : 'unknown';
  return { kind, detail };
}

/** Whether a retry met the trouble it was meant to end; two unknown ones are the same only in the same words. */
export function isSameTrouble(before: string, after: string): boolean {
  const [first, second] = [readTalkTrouble(before), readTalkTrouble(after)];
  return first.kind === second.kind && (first.kind !== 'unknown' || first.detail === second.detail);
}
