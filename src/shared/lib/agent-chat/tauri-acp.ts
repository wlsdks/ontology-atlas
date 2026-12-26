import { IS_CLAUDE_IN_TERMINAL } from '@/shared/config/agent/claude-in-terminal';
import { IS_CODEX_IN_TERMINAL } from '@/shared/config/agent/codex-in-terminal';
import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';
import { labelAsItRuns } from '@/shared/lib/agent-activity/agent-display-name';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

import { agentsOfTheTerminal } from './agents-of-the-terminal';

/** The agent programs found on this computer, as Rust (`src-tauri/crates/agent-setup/src/runtime.rs`) tells them. Outside Tauri, null. */

/** Rust `AcpRuntimeStatus` (serde camelCase). */
export interface AcpRuntimeStatus {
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
  launchKind: 'npx' | 'uvx' | 'binary';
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
  adapterPath: string | null;
  adapterPackage: string | null;
  /**
   * False means no app-owned permission checkpoint: the tool's own configuration applies and a
   * session mode cannot guard MCP writes, so only isolated runtimes open in-app chat.
   */
  isolated: boolean;
  /** The app can install it into its own folder after showing the pinned command. */
  installable: boolean;
  /** Past chats with it are here, so a missing sign-in is asked for in the chat and not in the setup. */
  chattedBefore?: boolean;
  /** The program is Atlas's own copy, in the app's folder, which no terminal finds by name. */
  cliInApp?: boolean;
}

/** A chat opens on it: signed in, or a chat used before that asks for its sign-in itself. Pure; O(1). */
export function opensAsChat(runtime: Pick<AcpRuntimeStatus, 'state' | 'chattedBefore'>): boolean {
  return runtime.state === 'ready' || (runtime.state === 'login-needed' && runtime.chattedBefore === true);
}

/** The signed-in agents first, so a chat that needs a sign-in is never the one opened unasked. O(n log n). */
export function signedInFirst<T extends Pick<AcpRuntimeStatus, 'state'>>(runtimes: readonly T[]): T[] {
  return runtimes.toSorted((left, right) => Number(right.state === 'ready') - Number(left.state === 'ready'));
}

/**
 * For a screen that picks who answers before anybody was asked: the person's own Claude Code is taken to answer once its
 * program is found, since its terminal opens signed in or not. Else another agent, whose sign-in stands on the disk, is
 * picked first and then kept. O(n).
 */
export function beforeAsked<T extends Pick<AcpRuntimeStatus, 'id' | 'state' | 'cliPath'>>(runtimes: readonly T[]): T[] {
  return runtimes.map((runtime) =>
    IS_CLAUDE_IN_TERMINAL && runtime.id === CLAUDE && runtime.state === 'login-unknown' && runtime.cliPath ? { ...runtime, state: 'ready' } : runtime);
}

const CLAUDE = AGENT_PROGRAMS.find(({ command }) => command === 'claude')!.id;

/** One `claude auth status` launch measured 88 MB; answers are reused this long. */
const LOGIN_CHECK_REUSE_MS = 60_000;
let lastLoginCheck: { startedAt: number; answer: Promise<AcpRuntimeStatus[]> } | null = null;

const namedAsItRuns = (list: AcpRuntimeStatus[]): AcpRuntimeStatus[] => list.map((runtime) => ({ ...runtime, label: labelAsItRuns(runtime) }));

/**
 * `probeLogin` launches each CLI (claude about 300ms), so it is off by default and the screen
 * corrects later. Login checks share one flight and are reused for `LOGIN_CHECK_REUSE_MS` unless
 * `force`; an answer asking for sign-in is not reused.
 */
export async function detectAcpRuntimes(
  options?: { probeLogin?: boolean; force?: boolean },
): Promise<AcpRuntimeStatus[] | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  const detect = async (probeLogin: boolean) => {
    const runtimes = namedAsItRuns(await invoke<AcpRuntimeStatus[]>('acp_detect_runtimes', { probeLogin }));
    return agentsOfTheTerminal(runtimes, {
      asks: probeLogin, isAfresh: options?.force === true, inTerminal: { claude: IS_CLAUDE_IN_TERMINAL, codex: IS_CODEX_IN_TERMINAL },
    });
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
