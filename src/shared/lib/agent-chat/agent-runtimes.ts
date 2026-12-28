import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';
import { labelAsItRuns } from '@/shared/lib/agent-activity/agent-display-name';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

import { agentsOfTheTerminal } from './agents-of-the-terminal';

/** The agent programs found on this computer, as Rust (`src-tauri/crates/agent-setup/src/runtime.rs`) tells them. Outside Tauri, null. */

/** Rust `AgentRuntimeStatus` (serde camelCase). */
export interface AgentRuntimeStatus {
  id: string;
  label: string;
  description: string;
  website: string | null;
  license: string | null;
  /** So the screen never claims an untested runtime was verified. */
  verified: boolean;
  icon: string | null;
  /**
   * `#RRGGBB`, only for pairs a person confirmed: registry icons are monochrome, and a colour
   * guessed from the name is worse than greyscale (`null`).
   */
  brandInk: string | null;
  /**
   * `cli-unknown` and `login-unknown` mean not verified; never report them as `ready`. Each state
   * implies a different next action.
   */
  state:
    | 'ready'
    | 'login-needed'
    | 'login-unknown'
    | 'cli-unknown'
    | 'cli-missing'
    | 'node-missing'
    | 'uvx-missing'
    | 'binary-missing';
  cliPath: string | null;
  /** The app can install it into its own folder after showing the pinned command. */
  installable: boolean;
  /** Told by the page of one that is signed out: a chat with it is in the open folder (`chats-here.ts`). */
  hasChatHere?: boolean;
  /** The program is Atlas's own copy, in the app's folder, which no terminal finds by name. */
  cliInApp?: boolean;
}

/** A chat opens on it: signed in, or signed out with a chat here, which a missing sign-in never takes away. Pure; O(1). */
export function opensAsChat(runtime: Pick<AgentRuntimeStatus, 'state' | 'hasChatHere'>): boolean {
  return runtime.state === 'ready' || (runtime.state === 'login-needed' && runtime.hasChatHere === true);
}

/** The signed-in agents first, so a chat that needs a sign-in is never the one opened unasked. O(n log n). */
export function signedInFirst<T extends Pick<AgentRuntimeStatus, 'state'>>(runtimes: readonly T[]): T[] {
  return runtimes.toSorted((left, right) => Number(right.state === 'ready') - Number(left.state === 'ready'));
}

/**
 * For a screen that picks who answers before anybody was asked: Claude Code is taken to answer once its
 * program is found, since its terminal opens signed in or not. Else another agent, whose sign-in stands on the disk, is
 * picked first and then kept. O(n).
 */
export function beforeAsked<T extends Pick<AgentRuntimeStatus, 'id' | 'state' | 'cliPath'>>(runtimes: readonly T[]): T[] {
  return runtimes.map((runtime) =>
    runtime.id === CLAUDE_RUNTIME && runtime.state === 'login-unknown' && runtime.cliPath ? { ...runtime, state: 'ready' } : runtime);
}

/** The agent whose accounts stand on Agents, and which every task runs. */
export const CLAUDE_RUNTIME = AGENT_PROGRAMS.find(({ command }) => command === 'claude')!.id;

/** One `claude auth status` launch measured 88 MB; answers are reused this long. */
const LOGIN_CHECK_REUSE_MS = 60_000;
let lastLoginCheck: { startedAt: number; answer: Promise<AgentRuntimeStatus[]> } | null = null;

const namedAsItRuns = (list: AgentRuntimeStatus[]): AgentRuntimeStatus[] => list.map((runtime) => ({ ...runtime, label: labelAsItRuns(runtime) }));

/**
 * `probeLogin` launches each CLI (claude about 300ms), so it is off by default and the screen
 * corrects later. Login checks share one flight and are reused for `LOGIN_CHECK_REUSE_MS` unless
 * `force`; an answer asking for sign-in is not reused.
 */
export async function detectAgentRuntimes(
  options?: { probeLogin?: boolean; force?: boolean },
): Promise<AgentRuntimeStatus[] | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  const detect = async (probeLogin: boolean) => {
    const runtimes = namedAsItRuns(await invoke<AgentRuntimeStatus[]>('acp_detect_runtimes', { probeLogin }));
    return agentsOfTheTerminal(runtimes, { asks: probeLogin, isAfresh: options?.force === true });
  };
  if (!options?.probeLogin) return detect(false);
  const now = Date.now();
  if (!options.force && lastLoginCheck && now - lastLoginCheck.startedAt < LOGIN_CHECK_REUSE_MS) {
    return lastLoginCheck.answer;
  }
  const check = { startedAt: now, answer: detect(true) };
  lastLoginCheck = check;
  const forget = () => {
    if (lastLoginCheck === check) lastLoginCheck = null;
  };
  check.answer.then((list) => {
    if (list.some((runtime) => runtime.state === 'login-needed' || runtime.state === 'login-unknown')) forget();
  }, forget);
  return check.answer;
}
