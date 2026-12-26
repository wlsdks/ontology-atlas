import { Channel } from '@tauri-apps/api/core';
import { labelAsItRuns } from '@/shared/lib/agent-activity/agent-display-name';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import type { TurnLimit } from '@/shared/contract/task-asks';

/**
 * Tauri IPC bridge for ACP (`src-tauri/crates/agent-hosting/src/acp/`); the Rust code is the source of truth. Outside
 * Tauri, detection and start return null, send and stop are no-ops, path permissions return ask. The
 * path permission policy lives only in Rust; a second copy would drift.
 */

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
  const detect = async (probeLogin: boolean) => namedAsItRuns(await invoke<AcpRuntimeStatus[]>('acp_detect_runtimes', { probeLogin }));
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

/** Rust `AdapterReadiness` (serde kebab-case). */
export type AcpAdapterReadiness = 'not-applicable' | 'ready' | 'fetched';

/** The slice of Rust's `AcpInstallProgress` this bridge reads; the doctor owns the full type. */
interface AdapterFetchProgress {
  runtimeId: string;
  job: string;
  stage: string;
  received: number | null;
}

function adapterBytes(progress: AdapterFetchProgress | null | undefined, runtimeId: string): number | null | undefined {
  if (!progress || progress.runtimeId !== runtimeId || progress.job !== 'adapter' || progress.stage !== 'downloading') return undefined;
  return progress.received;
}

/**
 * Fetches the pinned npx adapter in Rust before a session starts and resolves once it is in
 * npx's cache. Rust owns the download: dropping this promise (the panel closed) does not cancel
 * it, and a later call joins the one in flight. `onProgress` gets the bytes received so far, or
 * null before the first measurement, about once a second.
 */
export async function prepareAcpAdapter(
  runtimeId: string,
  onProgress: (bytes: number | null) => void,
): Promise<AcpAdapterReadiness | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  let unlisten: () => void = () => undefined;
  try {
    const { listen } = await import('@tauri-apps/api/event');
    unlisten = await listen<AdapterFetchProgress>('acp-install://progress', (event) => {
      const bytes = adapterBytes(event.payload, runtimeId);
      if (bytes !== undefined) onProgress(bytes);
    });
  } catch (error) {
    // Without the listener only the megabytes go missing; the fetch itself still runs.
    reportWebviewError('unhandledrejection', error);
  }
  try {
    // A fetch already running (started before the panel reopened) shows at once, not after a second.
    // Unread, the megabytes show from the next progress event; the fetch below still runs.
    const last = await invoke<AdapterFetchProgress | null>('acp_install_progress', { runtimeId }).catch((error: unknown) => {
      reportWebviewError('unhandledrejection', error);
      return null;
    });
    const bytes = adapterBytes(last, runtimeId);
    if (bytes !== undefined) onProgress(bytes);
    return await invoke<AcpAdapterReadiness>('acp_prepare_adapter', { runtimeId });
  } finally {
    unlisten();
  }
}

/**
 * `fixId` starts a conversation for one workarounds fix: `cwd` must be that fix's worktree or its
 * base, its edits inside them answer `allow-inside-fix-worktree`, and its agent starts as
 * `acpFixAgentStart` says. Without it the session is an ordinary vault conversation.
 *
 * `vaultServerAsks`: the session will be given Atlas's server with its own question before a write
 * on, so the program need not ask too. Saying so for a session that gets no such server keeps Codex
 * from opening it.
 *
 * `asksEveryWrite`: the setting, by which the program is told to ask about what a file lets it do.
 *
 * `mayHaveHand`: its chat shows what the agent does in the person's apps and lets them stop it. Only
 * then may the agent get there, and only by requests sent with a `HandTurn`.
 */
export async function startAcpSession(
  runtimeId: string,
  cwd: string,
  { fixId = null, vaultServerAsks = false, asksEveryWrite = false, mayHaveHand = false }: { fixId?: string | null; vaultServerAsks?: boolean; asksEveryWrite?: boolean; mayHaveHand?: boolean } = {},
): Promise<string | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  const stream: AcpSessionStream = { early: [], earlyChars: 0, overflowed: false, closed: false, listeners: new Set() };
  const onEvent = new Channel<AcpStreamEvent>((event) => deliver(stream, event));
  let sessionId: string;
  try {
    sessionId = await invoke<string>('acp_start', { runtimeId, cwd, fixId, vaultServerAsks, asksEveryWrite, mayHaveHand, onEvent });
  } catch (error) {
    closeStream(stream);
    throw error;
  }
  if (stream.overflowed) return refuseOverflow(sessionId, stream);
  sessionStreams.set(sessionId, stream);
  return sessionId;
}

/** What Rust cannot read in a prompt's line: how far it may go, and whether the person wrote it. */
export interface HandTurn {
  limit: TurnLimit;
  by: 'person' | 'app';
}

/**
 * Per session, the last send handed to Rust, settled either way. `acp_send` runs off the main
 * thread, where two sends in flight may start in either order, so each waits for the one before.
 */
const sendQueues = new Map<string, Promise<void>>();

/** A prompt without `handTurn` opens no turn in which the agent could use the person's apps. */
export async function sendAcpLine(sessionId: string, line: string, handTurn?: HandTurn): Promise<void> {
  const invoke = nativeInvoke();
  if (!invoke) return;
  const previous = sendQueues.get(sessionId);
  const said = { sessionId, line, ...(handTurn ? { handTurn } : {}) };
  const sent = previous
    ? previous.then(() => invoke<void>('acp_send', said))
    : invoke<void>('acp_send', said);
  const settled = sent.then(
    () => undefined,
    () => undefined,
  );
  sendQueues.set(sessionId, settled);
  void settled.then(() => {
    if (sendQueues.get(sessionId) === settled) sendQueues.delete(sessionId);
  });
  await sent;
}

export async function stopAcpSession(sessionId: string): Promise<void> {
  const invoke = nativeInvoke();
  if (!invoke) return;
  const stream = sessionStreams.get(sessionId);
  if (stream) closeStream(stream);
  sessionStreams.delete(sessionId);
  await invoke<void>('acp_stop', { sessionId });
}

/**
 * How a fix session's agent starts so its commands run in its own sandbox without a card
 * (`acp_fix_agent_start`): `sessionMeta` goes with `session/new`, and `mode` is set before the first
 * prompt. Null for an agent Atlas cannot start that way, or without the desktop bridge: then each
 * command asks.
 */
export interface FixAgentStart {
  sessionMeta: Record<string, unknown> | null;
  mode: string;
}

/** `sessionId` is Atlas's session id (`startAcpSession`'s), which holds the fix. */
export async function acpFixAgentStart(sessionId: string): Promise<FixAgentStart | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  try {
    return (await invoke<FixAgentStart | null>('acp_fix_agent_start', { sessionId })) ?? null;
  } catch {
    return null;
  }
}

type AcpStreamEvent =
  | { kind: 'message'; line: string }
  | { kind: 'stderr'; line: string }
  | { kind: 'notice'; message: string }
  | { kind: 'exit'; code: number | null };

interface AcpSessionHandlers {
  onMessage?: (line: string) => void;
  onStderr?: (line: string) => void;
  onNotice?: (message: string) => void;
  onExit?: (code: number | null) => void;
}

/** Events before the first listener wait for it. */
interface AcpSessionStream {
  early: AcpStreamEvent[] | null;
  earlyChars: number;
  overflowed: boolean;
  closed: boolean;
  listeners: Set<AcpSessionHandlers>;
}

const sessionStreams = new Map<string, AcpSessionStream>();
// O(1) per buffered event; retained startup text and event count are capped.
const MAX_EARLY_EVENTS = 256;
const MAX_EARLY_CHARS = 1_048_576;

function closeStream(stream: AcpSessionStream): void {
  stream.closed = true;
  stream.early = null;
  stream.earlyChars = 0;
  stream.listeners.clear();
}

async function refuseOverflow(sessionId: string, stream: AcpSessionStream): Promise<never> {
  closeStream(stream);
  sessionStreams.delete(sessionId);
  try {
    await nativeInvoke()?.('acp_stop', { sessionId });
  } catch (error) {
    // The partial replay is refused below either way; a child left running is the log's to tell.
    reportWebviewError('unhandledrejection', error);
  }
  throw new Error('acp-startup-buffer-overflow');
}

function dispatch(handlers: AcpSessionHandlers, event: AcpStreamEvent): void {
  if (event.kind === 'message') handlers.onMessage?.(event.line);
  else if (event.kind === 'stderr') handlers.onStderr?.(event.line);
  else if (event.kind === 'notice') handlers.onNotice?.(event.message);
  else handlers.onExit?.(event.code);
}

function deliver(stream: AcpSessionStream, event: AcpStreamEvent): void {
  if (stream.closed || stream.overflowed) return;
  if (stream.early) {
    const chars = event.kind === 'notice' ? event.message.length : event.kind === 'exit' ? 0 : event.line.length;
    if (stream.early.length >= MAX_EARLY_EVENTS || chars > MAX_EARLY_CHARS - stream.earlyChars) {
      stream.early = [];
      stream.earlyChars = 0;
      stream.overflowed = true;
      return;
    }
    stream.early.push(event);
    stream.earlyChars += chars;
  } else {
    for (const handlers of stream.listeners) dispatch(handlers, event);
  }
}

/** Listens to one session's own channel. Calling the returned function detaches. */
export async function listenToAcpSession(
  sessionId: string,
  handlers: AcpSessionHandlers,
): Promise<() => void> {
  const stream = sessionStreams.get(sessionId);
  if (!stream) return () => {};
  if (stream.overflowed) return refuseOverflow(sessionId, stream);
  stream.listeners.add(handlers);
  const early = stream.early ?? [];
  stream.early = null;
  stream.earlyChars = 0;
  for (const event of early) {
    if (stream.closed) break;
    dispatch(handlers, event);
  }
  return () => {
    stream.listeners.delete(handlers);
    if (stream.listeners.size === 0) {
      closeStream(stream);
      sessionStreams.delete(sessionId);
    }
  };
}
