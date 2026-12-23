import type { Page } from "@playwright/test";

import type {
  FixRecord,
  FixVerdict,
  WorkaroundProgress,
  WorkaroundReport,
} from "../../src/shared/lib/workarounds";
import type { FixAgentStart } from "../../src/shared/lib/agent-chat/tauri-acp";
import type { CheckPrepared, FixStarted } from "../../src/shared/lib/workarounds/tauri-workarounds";

/** The count names a capability by its document, as Rust does; the map draws it under its own id. */
export const documentOfNode = (id: string) => id.replace(/^capability:/, "capabilities/");
export const nodeOfDocument = (slug: string) => slug.replace(/^capabilities\//, "capability:");

/**
 * The workarounds lens's commands for a faked app runtime (`src-tauri/src/workarounds.rs`), laid over
 * the runtime `installDesktopRailRuntime` fakes: every other command goes on to it. A count waits
 * until the spec hands its report with `answerWorkarounds`, then arrives as the app sends it: the
 * working tree, then each week on the channel, then the whole report. A later count answers the
 * report handed last.
 *
 * With `fix`, a press on Fix makes the given worktree and a session started with a `fixId` is the
 * fix's agent: it answers ACP itself, says it fixed the cause in the fix's worktree and, in the
 * base's worktree, ends with the result line the check brief asks for. Rust's verdict and how it
 * starts the agent (`acp_fix_agent_start`) are the fixture's. Nothing here writes a file.
 */
export const WORKAROUND_COMMANDS = [
  "workarounds_read",
  "workarounds_fix_start",
  "workarounds_fix_list",
  "workarounds_fix_check_prepare",
  "workarounds_fix_judge",
  "workarounds_fix_discard",
  "workarounds_fix_remove",
  "workarounds_map_folder_brief",
] as const;

export interface FakeFix {
  started: FixStarted;
  prepared: CheckPrepared;
  verdict: FixVerdict;
  /** What the checking conversation writes last. */
  checkLine: string;
  /** How Rust starts the fix's agent so its commands run in its own sandbox; null when it cannot. */
  agentStart: FixAgentStart | null;
}

export interface FakeWorkarounds {
  /** Answers every count asked so far and every later one with `report`. */
  answer(report: WorkaroundReport): void;
  /** What Git lists from now on. */
  list(fixes: FixRecord[]): void;
  /** The lens's commands in the order the page asked them. */
  calls: string[];
  /** The line each fix session was prompted with, by the folder it started in. */
  prompts: { cwd: string; text: string }[];
  /** The check line Rust was asked to judge. */
  judged: (string | null)[];
  /** Each fix session's ACP requests in order: `session/new` with its `_meta.claudeCode`, `session/set_mode` with its mode. */
  acp: { cwd: string; method: string; detail: unknown }[];
}

export interface FakeWorkaroundsWindow {
  __fakeWorkarounds: FakeWorkarounds;
}

/** Call after `installDesktopRailRuntime`, whose runtime this one wraps. */
export async function serveFakeWorkarounds(page: Page, fix: FakeFix | null = null): Promise<void> {
  await page.addInitScript(installFakeWorkarounds, { commands: [...WORKAROUND_COMMANDS], fix });
}

export async function answerWorkarounds(page: Page, report: WorkaroundReport): Promise<void> {
  await page.evaluate((answered) => (window as unknown as FakeWorkaroundsWindow).__fakeWorkarounds.answer(answered), report);
}

export async function listWorkaroundFixes(page: Page, fixes: FixRecord[]): Promise<void> {
  await page.evaluate((listed) => (window as unknown as FakeWorkaroundsWindow).__fakeWorkarounds.list(listed), fixes);
}

export const fakeWorkarounds = (page: Page) =>
  page.evaluate(() => {
    const fake = (window as unknown as FakeWorkaroundsWindow).__fakeWorkarounds;
    return { calls: [...fake.calls], prompts: [...fake.prompts], judged: [...fake.judged], acp: [...fake.acp] };
  });

/** Runs in the page, so it uses nothing from this module. */
function installFakeWorkarounds({ commands, fix }: { commands: string[]; fix: FakeFix | null }): void {
  type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  interface Internals {
    invoke: Invoke;
  }
  interface Channel<T> {
    onmessage(message: T): void;
  }
  const host = window as unknown as { __TAURI_INTERNALS__?: Internals } & FakeWorkaroundsWindow;
  let answered: WorkaroundReport | null = null;
  let fixes: FixRecord[] = [];
  const waiting: ((report: WorkaroundReport) => void)[] = [];
  const calls: string[] = [];
  const prompts: { cwd: string; text: string }[] = [];
  const judged: (string | null)[] = [];
  const acp: { cwd: string; method: string; detail: unknown }[] = [];

  const read = async (channel: Channel<WorkaroundProgress>): Promise<WorkaroundReport> => {
    const report = answered ?? (await new Promise<WorkaroundReport>((resolve) => waiting.push(resolve)));
    channel.onmessage({ kind: "now", report: { ...report, weeks: [] } });
    report.weeks.forEach((week, index) => channel.onmessage({ kind: "week", index: index + 1, week }));
    return report;
  };

  const answer = (command: string, args: Record<string, unknown>): Promise<unknown> => {
    switch (command) {
      case "workarounds_read":
        return read(args.onProgress as Channel<WorkaroundProgress>);
      case "workarounds_fix_list":
        return Promise.resolve(fixes);
      case "workarounds_map_folder_brief":
        return Promise.resolve(`Write concepts for ${String(args.folder)}.`);
      case "workarounds_fix_start":
        return fix ? Promise.resolve(fix.started) : Promise.reject(new Error("no-repository"));
      case "workarounds_fix_check_prepare":
        return fix ? Promise.resolve(fix.prepared) : Promise.reject(new Error("worktree-gone"));
      case "workarounds_fix_judge":
        judged.push((args.checkLine as string | null) ?? null);
        return fix ? Promise.resolve(fix.verdict) : Promise.reject(new Error("worktree-gone"));
      default:
        return Promise.resolve(null);
    }
  };

  /** A fix's agent: one ACP session per `acp_start` that names a fix. */
  const sessions = new Map<string, { channel: Channel<{ kind: "message"; line: string }>; cwd: string }>();
  const agentAnswer = (sessionId: string, line: string) => {
    const session = sessions.get(sessionId)!;
    const message = JSON.parse(line) as {
      id?: number;
      method?: string;
      params?: { prompt?: { text?: string }[]; _meta?: { claudeCode?: unknown }; modeId?: string };
    };
    if (message.id === undefined || !message.method) return;
    if (message.method === "session/new" || message.method === "session/set_mode" || message.method === "session/prompt") {
      const detail = message.method === "session/new" ? message.params?._meta?.claudeCode ?? null : message.params?.modeId ?? null;
      acp.push({ cwd: session.cwd, method: message.method, detail });
    }
    const say = (payload: unknown) => session.channel.onmessage({ kind: "message", line: JSON.stringify(payload) });
    // After the send settles, as an adapter's reply arrives on its own.
    void Promise.resolve().then(() => {
      if (message.method === "session/prompt" && fix) {
        prompts.push({ cwd: session.cwd, text: (message.params?.prompt ?? []).map((block) => block.text ?? "").join("") });
        const text = session.cwd === fix.prepared.baseWorktree ? `Ran the check on both.\n${fix.checkLine}` : "Changed what made the wait necessary and added a check.";
        say({ jsonrpc: "2.0", method: "session/update", params: { sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } } });
        say({ jsonrpc: "2.0", id: message.id, result: { stopReason: "end_turn" } });
        return;
      }
      const result = message.method === "initialize" ? { protocolVersion: 1 }
        : message.method === "session/new" ? { sessionId }
          : message.method === "session/list" ? { sessions: [] } : {};
      say({ jsonrpc: "2.0", id: message.id, result });
    });
  };
  const fixSession = (command: string, args: Record<string, unknown>): Promise<unknown> | null => {
    if (command === "acp_start" && typeof args.fixId === "string") {
      const sessionId = `fix-session-${sessions.size + 1}`;
      sessions.set(sessionId, { channel: args.onEvent as Channel<{ kind: "message"; line: string }>, cwd: String(args.cwd) });
      return Promise.resolve(sessionId);
    }
    const sessionId = String(args.sessionId ?? "");
    if (!sessions.has(sessionId)) return null;
    if (command === "acp_send") agentAnswer(sessionId, String(args.line ?? "{}"));
    if (command === "acp_fix_agent_start") return Promise.resolve(fix?.agentStart ?? null);
    return Promise.resolve(command === "acp_permission_verdict" ? "ask" : null);
  };

  const wrap = (inner: Internals): Internals => ({
    ...inner,
    invoke(command, args = {}) {
      const session = fixSession(command, args);
      if (session) return session;
      if (!commands.includes(command)) return inner.invoke(command, args);
      calls.push(command);
      return answer(command, args);
    },
  });

  host.__fakeWorkarounds = {
    answer(report) {
      answered = report;
      for (const resolve of waiting.splice(0)) resolve(report);
    },
    list(listed) {
      fixes = listed;
    },
    calls,
    prompts,
    judged,
    acp,
  };
  if (host.__TAURI_INTERNALS__) {
    host.__TAURI_INTERNALS__ = wrap(host.__TAURI_INTERNALS__);
    return;
  }
  let wrapped: Internals | undefined;
  Object.defineProperty(host, "__TAURI_INTERNALS__", {
    configurable: true,
    get: () => wrapped,
    set: (inner: Internals) => {
      wrapped = wrap(inner);
    },
  });
}
