import { Channel } from '@tauri-apps/api/core';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

/**
 * Tauri IPC bridge for ACP (`src-tauri/src/acp/`); the Rust code is the source of truth. Outside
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
}

/** One `claude auth status` launch measured 88 MB; answers are reused this long. */
const LOGIN_CHECK_REUSE_MS = 60_000;
let lastLoginCheck: { startedAt: number; answer: Promise<AcpRuntimeStatus[]> } | null = null;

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
  if (!options?.probeLogin) return invoke<AcpRuntimeStatus[]>('acp_detect_runtimes', { probeLogin: false });
  const now = Date.now();
  if (!options.force && lastLoginCheck && now - lastLoginCheck.startedAt < LOGIN_CHECK_REUSE_MS) {
    return lastLoginCheck.answer;
  }
  const check = { startedAt: now, answer: invoke<AcpRuntimeStatus[]>('acp_detect_runtimes', { probeLogin: true }) };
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
 * base, its edits inside them answer `allow-inside-fix-worktree`, and its commands may go through the
 * sandboxed `acpTerminal*` calls. Without it the session is an ordinary vault conversation.
 */
export async function startAcpSession(
  runtimeId: string,
  cwd: string,
  fixId: string | null = null,
): Promise<string | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  const stream: AcpSessionStream = { early: [], earlyChars: 0, overflowed: false, closed: false, listeners: new Set() };
  const onEvent = new Channel<AcpStreamEvent>((event) => deliver(stream, event));
  let sessionId: string;
  try {
    sessionId = await invoke<string>('acp_start', { runtimeId, cwd, fixId, onEvent });
  } catch (error) {
    closeStream(stream);
    throw error;
  }
  if (stream.overflowed) return refuseOverflow(sessionId, stream);
  sessionStreams.set(sessionId, stream);
  return sessionId;
}

/**
 * Per session, the last send handed to Rust, settled either way. `acp_send` runs off the main
 * thread, where two sends in flight may start in either order, so each waits for the one before.
 */
const sendQueues = new Map<string, Promise<void>>();

export async function sendAcpLine(sessionId: string, line: string): Promise<void> {
  const invoke = nativeInvoke();
  if (!invoke) return;
  const previous = sendQueues.get(sessionId);
  const sent = previous
    ? previous.then(() => invoke<void>('acp_send', { sessionId, line }))
    : invoke<void>('acp_send', { sessionId, line });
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
 * `allow-inside-vault-hidden`: inside, but a component below the root starts with `.` once links resolve.
 * `allow-inside-code-folder`: outside the vault, inside the one code folder it is bound to, never a dot
 * or secret-named path; Rust answers it only when the vault answer is `ask`.
 * `allow-inside-fix-worktree`: only in a session started with a `fixId`, inside that fix's own worktree
 * folders once links resolve, never its `.git` or a secret-named file. Such a session gets no other allow.
 */
export type AcpPermissionVerdict =
  | 'allow-inside-vault'
  | 'allow-inside-vault-hidden'
  | 'allow-inside-code-folder'
  | 'allow-inside-fix-worktree'
  | 'ask';

const KNOWN_VERDICTS: ReadonlySet<string> = new Set<AcpPermissionVerdict>([
  'allow-inside-vault',
  'allow-inside-vault-hidden',
  'allow-inside-code-folder',
  'allow-inside-fix-worktree',
  'ask',
]);

/**
 * Is this path inside the vault. **An unknown path is `ask`** — the less a request can be
 * judged, the less it may pass unchallenged. No bridge (web) and an unknown answer are `ask` too.
 */
export async function acpPermissionVerdict(
  sessionId: string,
  filePath: string | null,
): Promise<AcpPermissionVerdict> {
  const invoke = nativeInvoke();
  if (!invoke) return 'ask';
  const verdict = await invoke<unknown>('acp_permission_verdict', {
    sessionId,
    filePath,
  });
  return typeof verdict === 'string' && KNOWN_VERDICTS.has(verdict) ? verdict as AcpPermissionVerdict : 'ask';
}

/**
 * Rust's verdict on a shell command: `allow-inside-code-folder` only for a chain of read-only programs
 * whose every path stays in the session's code folder or vault. No bridge or an unknown answer is `ask`.
 */
export async function acpCommandVerdict(
  sessionId: string,
  command: string,
  cwd: string | null,
): Promise<AcpPermissionVerdict> {
  const invoke = nativeInvoke();
  if (!invoke) return 'ask';
  const verdict = await invoke<unknown>('acp_command_verdict', { sessionId, command, cwd });
  return verdict === 'allow-inside-code-folder' ? verdict : 'ask';
}

/** ACP `terminal/create` params, as the agent sent them. */
export interface AcpTerminalRequest {
  command: string;
  args?: string[];
  env?: Array<{ name: string; value: string }>;
  cwd?: string | null;
  outputByteLimit?: number | null;
}

/**
 * Rust's answer to a fix session's command: started inside the sandbox, or waiting on a card. The
 * token names the command Rust kept; sent back after the person allowed it, Rust runs that command.
 */
export type AcpTerminalCreated =
  | { kind: 'started'; terminalId: string }
  | { kind: 'needsCard'; token: string; reason: 'cwd-outside-fix' | 'git-remote-or-merge' | 'gh' };

export interface AcpTerminalExit {
  exitCode: number | null;
  signal: string | null;
}

export interface AcpTerminalOutput {
  output: string;
  truncated: boolean;
  exitStatus: AcpTerminalExit | null;
}

/**
 * Asks Rust, just before the person's yes on the agent's own shell command reaches the agent, whether
 * the command's fix may still run anything (`acp_fix_shell_check`). Null when it may; otherwise why
 * not, Rust's line for an untrusted fix. Without the desktop bridge nothing can be checked, so no.
 */
export async function acpFixShellCheck(sessionId: string | null): Promise<string | null> {
  const invoke = nativeInvoke();
  if (!invoke || !sessionId) return 'bridge-unavailable';
  try {
    await invoke<void>('acp_fix_shell_check', { sessionId });
    return null;
  } catch (error) {
    return typeof error === 'string' && error ? error : 'fix-check-failed';
  }
}

function terminalInvoke() {
  const invoke = nativeInvoke();
  if (!invoke) throw new Error('bridge-unavailable');
  return invoke;
}

/** `sessionId` is Atlas's session id (`startAcpSession`'s), which holds the fix. */
export function acpTerminalCreate(
  sessionId: string,
  request: AcpTerminalRequest,
  approval: string | null = null,
): Promise<AcpTerminalCreated> {
  return terminalInvoke()<AcpTerminalCreated>('acp_terminal_create', {
    sessionId,
    request: {
      command: request.command,
      args: request.args ?? [],
      env: request.env ?? [],
      cwd: request.cwd ?? null,
      outputByteLimit: request.outputByteLimit ?? null,
    },
    approval,
  });
}

export function acpTerminalOutput(sessionId: string, terminalId: string): Promise<AcpTerminalOutput> {
  return terminalInvoke()<AcpTerminalOutput>('acp_terminal_output', { sessionId, terminalId });
}

export function acpTerminalWait(sessionId: string, terminalId: string): Promise<AcpTerminalExit> {
  return terminalInvoke()<AcpTerminalExit>('acp_terminal_wait', { sessionId, terminalId });
}

export function acpTerminalKill(sessionId: string, terminalId: string): Promise<void> {
  return terminalInvoke()<void>('acp_terminal_kill', { sessionId, terminalId });
}

export function acpTerminalRelease(sessionId: string, terminalId: string): Promise<void> {
  return terminalInvoke()<void>('acp_terminal_release', { sessionId, terminalId });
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
