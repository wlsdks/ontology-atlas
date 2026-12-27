/**
 * How the stand-in Claude Code (`stand-in-claude.mjs`) uses the server `atlas-hand` it was handed: as a
 * child of its own, each call under one id in every hook and at the door. A line of a request decides:
 *
 *   HAND <app>                  looks, writes into the field, presses "Add" and says what came back
 *   HAND <app> ONLY LOOK        looks
 *   HAND <app> THEN <other>     the same in one app, then in the other
 *   HAND <app> SLOW             looks and presses "Slow", which takes five seconds, for a Stop
 *   HAND <app> TWICE            presses "Add" again without a new look
 *   HAND <app> PRESS <a>, <b>   looks and presses those parts, for an app that is not our own
 *
 * It writes only where the hand lends a tool `write`.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";

export const SERVER = "atlas-hand";
const FIELD = "New item";
const WRITTEN = "Bread";
const NEVER_ASKS = new Set(["auto", "bypassPermissions"]);

/** What a request asks to be done with the hand: each step is an app and the parts to press there. */
export function handSteps(words) {
  const line = /^.*?\bHAND (.+?)\s*$/m.exec(words)?.[1];
  if (!line) return null;
  const [, own, parts] = /^(.+?) PRESS (.+)$/.exec(line) ?? [];
  if (parts) return [{ app: own, presses: parts.split(",").map((part) => part.trim()) }];
  const [, app, how] = /^(.+?)(?: (ONLY LOOK|SLOW|TWICE))?$/.exec(line);
  if (how === "ONLY LOOK") return [{ app, presses: [] }];
  if (how === "SLOW") return [{ app, presses: ["Slow"] }];
  if (how === "TWICE") return [{ app, writes: true, presses: ["Add", "Add"] }];
  return line.split(" THEN ").map((one) => ({ app: one, writes: true, presses: ["Add"] }));
}

/**
 * Does `steps` and gives what came back. `hook` answers with what Atlas decided, `isAllowed` asks the person,
 * `mode` is the permission mode, and `stopped` aborts once they stop the turn.
 */
export async function workByHand(steps, { server, hook, isAllowed, mode, stopped }) {
  const cut = new Promise((resolve) => { stopped.addEventListener("abort", () => resolve(), { once: true }); });

  /** One call: told before, asked for where Atlas or the mode says so, made with the same id, and told again. */
  const call = async (tool, given) => {
    const told = { tool_use_id: `toolu_${randomUUID().replaceAll("-", "").slice(0, 24)}`, tool_name: `mcp__${SERVER}__${tool}`, tool_input: given, mcp_server: { name: SERVER, source: "dynamic" } };
    const judged = await hook("PreToolUse", told);
    if (stopped.aborted) return null;
    if (judged?.permissionDecision === "deny") return { text: judged.permissionDecisionReason ?? "It was refused.", isError: true };
    if (judged?.permissionDecision === "ask" || (judged?.permissionDecision !== "allow" && !NEVER_ASKS.has(mode))) {
      const may = await Promise.race([isAllowed(told), cut]);
      if (stopped.aborted) return null;
      if (!may) return { text: "It was not allowed.", isError: true };
    }
    const made = server.call(tool, given, told.tool_use_id);
    const came = await Promise.race([made.answer, cut]);
    if (came === undefined) {
      made.giveUp();
      await hook("PostToolUseFailure", { ...told, error: "It was stopped.", is_interrupt: true });
      return null;
    }
    if (came.isError) await hook("PostToolUseFailure", { ...told, error: came.text, is_interrupt: false });
    else await hook("PostToolUse", { ...told, tool_response: came.content });
    return came;
  };

  const said = [];
  const goesOn = async (tool, given) => {
    const came = await call(tool, given);
    if (came) said.push(`${tool} ${given.app}:\n${came.text}`);
    return came !== null && !came.isError;
  };
  const does = async ({ app, writes, presses }, lent) => {
    if (!await goesOn("look", { app })) return false;
    if (writes && lent.includes("write") && !await goesOn("write", { app, part: FIELD, text: WRITTEN })) return false;
    for (const part of presses) if (!await goesOn("press", { app, part })) return false;
    return true;
  };
  try {
    if (!server) throw new Error(`Atlas handed over no server ${SERVER}`);
    const lent = await server.tools();
    for (const step of steps) if (!await does(step, lent)) break;
  } catch (error) {
    said.push(`The hand is out of reach: ${error.message}`);
  }
  return said.join("\n\n");
}

/** Starts the server as a child of this process: Atlas answers no other. */
export function joinServer({ command, args, env = {} }, version) {
  const child = spawn(command, args, { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, ...env } });
  const waiting = new Map();
  let last = 0;
  let gone = null;
  const over = (why) => {
    gone ??= new Error(why);
    for (const { reject } of waiting.values()) reject(gone);
    waiting.clear();
  };
  child.on("error", (error) => over(error.message));
  child.on("close", () => over("its program ended"));
  child.stdin.on("error", () => {});
  createInterface({ input: child.stdout }).on("line", (line) => {
    const { id, result, error } = JSON.parse(line);
    const asked = waiting.get(id);
    waiting.delete(id);
    if (error) asked?.reject(new Error(error.message));
    else asked?.resolve(result);
  });
  const tell = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  const ask = (method, params) => {
    last += 1;
    const id = last;
    const answer = new Promise((resolve, reject) => {
      if (gone) return reject(gone);
      waiting.set(id, { resolve, reject });
      tell({ id, method, params });
    });
    return { id, answer };
  };
  const ready = ask("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "claude-code", version } }).answer
    .then(() => tell({ method: "notifications/initialized" }));
  // Whoever calls a tool hears of a failure; until then nobody listens.
  ready.catch(() => {});
  return {
    tools: async () => {
      await ready;
      const { tools } = await ask("tools/list", {}).answer;
      return tools.map(({ name }) => name);
    },
    call: (name, given, toolCallId) => {
      const { id, answer } = ask("tools/call", { name, arguments: given, _meta: { "claudecode/toolUseId": toolCallId, progressToken: last } });
      return {
        answer: answer.then(({ content, isError = false }) => ({ content, text: content.map(({ text }) => text).join("\n"), isError })),
        giveUp: () => {
          answer.catch(() => {});
          tell({ method: "notifications/cancelled", params: { requestId: id, reason: "interrupted" } });
        },
      };
    },
  };
}
