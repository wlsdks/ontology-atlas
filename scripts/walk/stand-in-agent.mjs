#!/usr/bin/env node
/**
 * An agent for `pnpm walk -- start <walker> --stand-in`: speaks the protocol of Codex's adapter on
 * its pipes and calls no model, so a chat can be walked with nobody signed in.
 *
 * What a request says decides what it does: `WRITE <path>` asks to write a wiki page there and
 * writes it once allowed, `SLOW` answers for a minute, anything else for half a second. Each line it
 * hears goes to `stand-in/heard.log` in the walker's home, and what was said to `stand-in/chats.json`
 * there, by which it tells a conversation again.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const ANSWER = { lines: 6, everyMs: 60 };
const SLOW_ANSWER = { lines: 60, everyMs: 1000 };
const MODES = { currentModeId: "auto", availableModes: [{ id: "read-only", name: "Read only" }, { id: "auto", name: "Auto" }] };
const OPTIONS = [
  { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
  { optionId: "reject_once", name: "Reject", kind: "reject_once" },
];
const PAGE = "---\nkind: wiki\ntitle: Written\n---\n# Written\n";

/** The programs Atlas looks for, as files in `folder` that a walker's home puts on its path. */
export function installStandIn(folder) {
  mkdirSync(folder, { recursive: true });
  const program = (name, body) => writeFileSync(path.join(folder, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  program("codex", '[ "$1" = "--version" ] && { echo "codex-cli 0.99.0"; exit 0; }\necho "Logged in using ChatGPT"');
  program("codex-acp", `exec '${process.execPath}' '${fileURLToPath(import.meta.url)}' "$@"`);
}

/** Answers what `hear` is given; `say` takes one message of the protocol, `chats` keeps what was said. */
export function standInAgent({ say, chats, write, later = setTimeout }) {
  const open = new Map();
  const asked = new Map();
  let made = 0;
  let question = 9000;

  const update = (sessionId, told) => say({ method: "session/update", params: { sessionId, update: told } });
  const speak = (sessionId, who, text) => update(sessionId, { sessionUpdate: `${who}_message_chunk`, content: { type: "text", text } });
  const keep = (sessionId, who, text) => chats.change(sessionId, (chat) => ({ ...chat, at: new Date().toISOString(), said: [...chat.said, [who, text]] }));
  const answer = (sessionId, text) => {
    keep(sessionId, "agent", text);
    speak(sessionId, "agent", text);
  };

  const askToWrite = (sessionId, file, end) => {
    question += 1;
    const content = [{ type: "diff", path: file, oldText: null, newText: PAGE }];
    const toolCall = { toolCallId: `write-${question}`, title: `Write ${file}`, kind: "edit", status: "pending", locations: [{ path: file }], content };
    update(sessionId, { sessionUpdate: "tool_call", ...toolCall });
    say({ id: question, method: "session/request_permission", params: { sessionId, toolCall, options: OPTIONS } });
    asked.set(question, (outcome) => {
      const isAllowed = outcome?.outcome === "selected" && outcome.optionId === "allow_once";
      if (isAllowed) write(file, PAGE);
      update(sessionId, { sessionUpdate: "tool_call_update", toolCallId: toolCall.toolCallId, status: isAllowed ? "completed" : "failed" });
      answer(sessionId, isAllowed ? "Wrote it." : "Did not write it.");
      end("end_turn");
    });
  };

  const answers = {
    initialize: () => ({ protocolVersion: 1, agentCapabilities: { loadSession: true, promptCapabilities: {}, sessionCapabilities: { list: {} } }, authMethods: [] }),
    "session/list": () => ({
      sessions: Object.entries(chats.all()).filter(([, { said }]) => said.length > 0)
        .map(([sessionId, { cwd, said, at }]) => ({ sessionId, cwd, title: said[0][1].slice(0, 60), updatedAt: at })),
    }),
    "session/new": ({ cwd }) => {
      made += 1;
      const sessionId = `stand-in-${process.pid}-${made}`;
      chats.change(sessionId, (chat) => ({ ...chat, cwd }));
      return { sessionId, modes: MODES, models: { availableModels: [], currentModelId: null } };
    },
    "session/load": ({ sessionId }) => {
      for (const [who, text] of chats.all()[sessionId]?.said ?? []) speak(sessionId, who, text);
      return { modes: MODES };
    },
  };

  const prompt = (id, { sessionId, prompt: blocks }) => {
    const words = blocks.map(({ text }) => text ?? "").join(" ");
    keep(sessionId, "user", words);
    let isOver = false;
    const end = (stopReason) => {
      if (isOver) return;
      isOver = true;
      open.delete(sessionId);
      say({ id, result: { stopReason } });
    };
    open.set(sessionId, end);
    const file = /WRITE (\S+)/.exec(words)?.[1];
    if (file) return askToWrite(sessionId, file, end);
    const { lines, everyMs } = words.includes("SLOW") ? SLOW_ANSWER : ANSWER;
    const line = (n) => {
      if (isOver) return;
      answer(sessionId, `Line ${n} of the answer, long enough to wrap in a narrow panel and to scroll.\n\n`);
      if (n === lines) end("end_turn");
      else later(() => line(n + 1), everyMs);
    };
    later(() => line(1), everyMs);
  };

  return function hear({ id, method, params, result }) {
    if (method === undefined) {
      asked.get(id)?.(result?.outcome);
      asked.delete(id);
    } else if (method === "session/prompt") prompt(id, params);
    else if (method === "session/cancel") open.get(params.sessionId)?.("cancelled");
    else if (id !== undefined) say({ id, result: answers[method]?.(params) ?? {} });
  };
}

function chatsIn(file) {
  const all = () => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {});
  return {
    all,
    change(sessionId, change) {
      const chats = all();
      chats[sessionId] = change(chats[sessionId] ?? { said: [] });
      writeFileSync(file, JSON.stringify(chats));
    },
  };
}

if (import.meta.main) {
  const folder = path.join(process.env.HOME, "stand-in");
  mkdirSync(folder, { recursive: true });
  const hear = standInAgent({
    say: (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`),
    chats: chatsIn(path.join(folder, "chats.json")),
    write: (file, text) => {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, text);
    },
  });
  createInterface({ input: process.stdin }).on("line", (line) => {
    appendFileSync(path.join(folder, "heard.log"), `${line.slice(0, 2000)}\n`);
    hear(JSON.parse(line));
  });
}
