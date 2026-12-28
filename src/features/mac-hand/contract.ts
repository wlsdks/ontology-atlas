// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p mac-hand --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** The icon of one app of this Mac. */
    hand_app_icon: { kind: 'fetch'; input: HandAppIconInput; output: AppIcon; code: never };
    /** The apps of this Mac by name, and which of them an agent can never use. */
    hand_apps: { kind: 'fetch'; input: HandAppsInput; output: AppsFound; code: never };
    /** Whether this Atlas has Atlas Hand at all, without reading what the person chose. */
    hand_is_offered: { kind: 'fetch'; input: HandIsOfferedInput; output: boolean; code: never };
  }
  interface Acts {
    /** Answers an agent that wants to use an app of this Mac. */
    hand_ask_answer: { kind: 'act'; input: HandAskAnswerInput; shown: null; did: GoesOn; code: 'hand-answer-not-fitting' | 'hand-ask-not-waiting' | 'hand-picks-not-kept' };
    /** Shows or hides the small window that turns agents' use of this Mac off. */
    hand_control_set: { kind: 'act'; input: HandControlSetInput; shown: null; did: null; code: 'hand-control-not-kept' };
    /** Lets agents use only the picked apps of this Mac again. */
    hand_every_app_off: { kind: 'act'; input: HandEveryAppOffInput; shown: null; did: null; code: 'hand-not-offered' };
    /** Lets agents use every app of this Mac that is not shut, without a pick. */
    hand_every_app_on: { kind: 'act'; input: HandEveryAppOnInput; shown: null; did: null; code: 'hand-every-app-off-again' | 'hand-picks-not-kept' };
    /** Lets an agent that waits or was stopped go on in its app. */
    hand_go_on: { kind: 'act'; input: HandGoOnInput; shown: null; did: GoesOn; code: 'hand-not-at-work' };
    /** Has Atlas Hand ask macOS for its permission and opens the page where the person gives it. */
    hand_permission_ask: { kind: 'act'; input: HandPermissionAskInput; shown: null; did: null; code: 'hand-helper-not-there' | 'hand-not-offered' | 'hand-settings-not-opened' };
    /** Lets agents look at and press one app of this Mac from now on. */
    hand_pick: { kind: 'act'; input: HandPickInput; shown: null; did: PickRow; code: 'hand-app-not-found' | 'hand-app-shut' | 'hand-app-unsigned' | 'hand-picks-not-kept' | 'hand-several-copies' };
    /** Lets no further act of a conversation start in any app. */
    hand_stop: { kind: 'act'; input: HandStopInput; shown: null; did: HandStopped; code: 'hand-not-at-work' };
    /** Stops every agent in the apps of this Mac and lets none in until the person turns it on. */
    hand_turn_off: { kind: 'act'; input: HandTurnOffInput; shown: null; did: null; code: 'hand-not-offered' };
    /** Lets agents use the allowed apps of this Mac again. */
    hand_turn_on: { kind: 'act'; input: HandTurnOnInput; shown: null; did: null; code: 'hand-on-not-kept' | 'hand-turned-off-again' };
    /** Takes one app off the list, so no agent looks at it or presses it. */
    hand_unpick: { kind: 'act'; input: HandUnpickInput; shown: null; did: null; code: 'hand-app-not-picked' | 'hand-picks-not-kept' };
  }
  interface Streams {
    /** Which Mac apps are allowed, what an agent asks for, does and did in them. */
    hand_state: { kind: 'stream'; input: HandStateInput; snapshot: HandStateSnapshot; item: HandStateItem; code: never };
  }
}

export type ActKind = "open" | "press" | "write" | "set" | "menu" | "key";

export type AppIcon = {
/**
 * 64 by 64 points in base64, or `null` for an app without one.
 */
png: string | null, };

/**
 * The bundle identifier of an app.
 */
export type AppId = string;

export type AppName = { id: AppId, name: string, };

export type AppRow = { id: AppId, name: string, isPicked: boolean,
/**
 * Why it cannot be picked. `null` for an app that can.
 */
shutFor: ShutFor | null,
/**
 * It can be picked, and can run any code.
 */
runsCode: boolean, };

/**
 * The apps of this computer whose name has what the person looks for.
 */
export type AppsFound = {
/**
 * Those that run.
 */
open: Array<AppRow>, others: Array<AppRow>,
/**
 * How many more there are than these.
 */
more: Count, };

/**
 * How many.
 */
export type Count = number;

/**
 * Which `HandEnding` it was, without its words.
 */
export type EndingWord = "shown" | "changed" | "nothing-changed" | "cannot-tell" | "only-looked" | "stopped" | "waits-for-front" | "permission-off";

/**
 * What the page does after a press that ends a wait.
 */
export type GoesOn = {
/**
 * No turn is open, or the agent was told to wait for a message: the page sends it a fixed line to go on
 * once it can hear one.
 */
send: boolean, };

export type HandAnswer = "refuse" | "this-request" | "this-conversation" | "always";

export type HandAppIconInput = {
/**
 * The bundle identifier of an app `hand_apps` or `hand_state` told.
 */
id: string, };

export type HandAppsInput = {
/**
 * A part of a name. Every app has an empty one.
 */
find: string, };

/**
 * An agent that wants to use an app the person has not answered for.
 */
export type HandAsk = { id: HandAskId, conversation: HandConversation, app: AppName, agent: string,
/**
 * The place of an app neither Apple nor a Developer ID has signed. Its name is then anybody's word, so
 * the page shows its identifier and this. `null` for one with a known signer.
 */
unknownSignerPlace: string | null,
/**
 * The app can run any code, so an agent in it could do whatever the person can.
 */
runsCode: boolean, askedAt: Moment,
/**
 * Another app was read in this turn.
 */
alsoRead: AppName | null, };

export type HandAskAnswerInput = {
/**
 * The id of an ask `hand_state` told.
 */
ask: string, answer: HandAnswer, };

export type HandAskId = string;

export type HandAtWork = { conversation: HandConversation, app: AppName, beganAt: Moment, lastActAt: Moment, waits: HandWaits,
/**
 * The person stopped it. It does nothing more there until they let it go on or write.
 */
isStopped: boolean,
/**
 * `false` once the agent has answered, while something still waits for the person.
 */
isTurnOpen: boolean, steps: Array<HandStep>, };

/**
 * The small window on the screen that says the same as the switch, whatever Atlas shows.
 */
export type HandControl = {
/**
 * As the person wants it. It comes with the first app they pick, or once they allow every app.
 */
isShown: boolean,
/**
 * Control, Command and the full stop turn the hand off and on from any app now.
 */
hasKeys: boolean, };

export type HandControlSetInput = { isShown: boolean, };

/**
 * The conversation an agent's call came from: the id its panel knows it by in a chat, its terminal in Work.
 */
export type HandConversation = string;

/**
 * What a turn's acts in one app came to, as Atlas read it and never as the agent told it.
 */
export type HandEnding = { "kind": "shown", what: string, within: string | null, } | { "kind": "changed", after: string, new: string | null, } | { "kind": "nothing-changed", after: string, } | { "kind": "cannot-tell" } | { "kind": "only-looked" } | { "kind": "stopped",
/**
 * The act that was already on its way.
 */
sent: string | null, } | { "kind": "waits-for-front" } | { "kind": "permission-off" };

/**
 * Whether agents are asked about no app beside those that need a yes of their own.
 */
export type HandEveryApp = {
/**
 * Never `true` before the person's choices are read.
 */
isAllowed: boolean,
/**
 * `false` where the keychain did not take Off: the next Atlas may begin with every app allowed. `null` until
 * it has answered.
 */
isKept: boolean | null, };

export type HandEveryAppOffInput = Record<symbol, never>;

export type HandEveryAppOnInput = Record<symbol, never>;

export type HandGoOnInput = { conversation: string,
/**
 * The person lets it work while they are in the app themselves.
 */
whileInFront: boolean, };

export type HandIsOfferedInput = Record<symbol, never>;

/**
 * What macOS lets the helper do in one app.
 */
export type HandPermission = "allowed" | "this-app-not" | "off" | "unknown";

export type HandPermissionAskInput = Record<symbol, never>;

export type HandPickInput = {
/**
 * The bundle identifier of an app `hand_apps` told.
 */
id: string, };

/**
 * One turn on one app.
 */
export type HandRecord = { id: HandRecordId, conversation: HandConversation, app: AppName, startedAt: Moment, tookMs: Millis, steps: Array<HandStep>, ending: HandEnding,
/**
 * When Atlas looked for the last time.
 */
readAt: Moment | null,
/**
 * Held in memory only, so it is gone once Atlas has quit.
 */
seen: SeenRows | null, };

/**
 * The id the last line of an agent's answer names after `atlas-record: `.
 */
export type HandRecordId = string;

export type HandStateInput = Record<symbol, never>;

/**
 * Each takes the place of what was told of the same thing before, or takes it away.
 */
export type HandStateItem = { "kind": "switched", switch: HandSwitch, } | { "kind": "control-set", control: HandControl, } | { "kind": "troubled",
/**
 * `null` once there is none.
 */
trouble: HandTrouble | null, } | { "kind": "macos-says", permission: HandPermission, } | { "kind": "every-app-set", everyApp: HandEveryApp, } | { "kind": "picked", row: PickRow, } | { "kind": "unpicked", app: AppId, } | { "kind": "asks", ask: HandAsk, } | { "kind": "answered", ask: HandAskId, } | { "kind": "works", atWork: HandAtWork, } | { "kind": "left", conversation: HandConversation, app: AppId, } | { "kind": "recorded", record: HandRecord, } | { "kind": "forgotten", record: HandRecordId, };

export type HandStateSnapshot = {
/**
 * `false` where there is no hand at all: not a Mac, or a build without it.
 */
isOffered: boolean, switch: HandSwitch, control: HandControl,
/**
 * The person adds Atlas Hand to the list in System Settings, as macOS 27.3 wants it. Before that it is in
 * the list, and they switch it on.
 */
isListAddedTo: boolean, trouble: HandTrouble | null,
/**
 * What macOS lets the helper do at all, whatever is picked.
 */
permission: HandPermission, everyApp: HandEveryApp, picks: Array<PickRow>,
/**
 * The one that came first, first.
 */
asks: Array<HandAsk>, atWork: Array<HandAtWork>,
/**
 * The oldest first.
 */
records: Array<HandRecord>, };

export type HandStep = { n: number, act: ActKind,
/**
 * The part, the menu's last word, the key or the app that was opened.
 */
part: string,
/**
 * What was written, 80 letters.
 */
text: string | null, became: StepBecame,
/**
 * The name of the first new part that has one.
 */
what: string | null, };

export type HandStopInput = { conversation: string, };

export type HandStopped = {
/**
 * The act that was already on its way, by the part it went to.
 */
sent: string | null, };

/**
 * Whether agents may use the apps of this Mac at all.
 */
export type HandSwitch = { isOn: boolean,
/**
 * `false` where this Mac did not keep it: the next Atlas may begin with it on, or off where it is on. `null`
 * until the disk, and the keychain where Atlas is signed for it, have answered.
 */
isKept: boolean | null,
/**
 * What acted last as it was turned off, until it is on again. Its steps are in `atWork`, and in the
 * newest record of that conversation and app once the turn is over.
 */
stopped: StoppedWork | null, };

/**
 * Why the hand cannot work, or knows no pick, whatever the person picks.
 */
export type HandTrouble = "picks-of-a-newer-atlas" | "picks-not-readable" | "atlas-not-signed";

export type HandTurnOffInput = Record<symbol, never>;

export type HandTurnOnInput = Record<symbol, never>;

export type HandUnpickInput = {
/**
 * The bundle identifier of an app that is picked.
 */
id: string, };

/**
 * What a call of the hand is held for.
 */
export type HandWaits = "nothing" | "person" | "front" | "permission" | "app-permission";

export type LastTurn = { ending: EndingWord, endedAt: Moment, };

/**
 * A duration or an age in milliseconds; its field ends in `Ms`.
 */
export type Millis = number;

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

export type PickRow = { id: AppId, name: string, permission: HandPermission,
/**
 * What the last turn on this app came to.
 */
last: LastTurn | null,
/**
 * Nobody known made it or it can run any code, so this pick counts also while every app is allowed.
 */
needsOwnYes: boolean, };

export type SeenRow = { text: string, isNew: boolean, };

export type SeenRows = { within: string | null, rows: Array<SeenRow>, };

/**
 * Why an app cannot be picked.
 */
export type ShutFor = "terminal" | "editor" | "passwords" | "system-settings" | "ai-app" | "finder" | "browser" | "atlas";

export type StepBecame = "sent" | "changed" | "nothing" | "unknown";

export type StoppedWork = { conversation: HandConversation, app: AppName, };
