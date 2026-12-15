import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

/**
 * A scripted model runner on 127.0.0.1 for the agent-turn check of the built app. It speaks the
 * OpenAI grammar the app's local branch sends (`src-tauri/src/llm/agent_turn/provider/local.rs`):
 * the model list a connection check reads, a 404 for Ollama's `/api/show` (a runner that is not
 * Ollama has no cloud models), and chat completions that answer one turn: the read the request
 * pins with `tool_choice`, then a cited answer. Every chat request after that answer is held open
 * until the app drops it, which is the Stop path. It never contacts another host.
 */

export const PROOF_MODEL = "atlas-proof-model";

/** The files the probe and this runner use to hand the turn back and forth inside the vault. */
export const HOLDING_SIGNAL = ".ontology-atlas/agent-turn-proof-holding";
export const CAPTURED_SIGNAL = ".ontology-atlas/agent-turn-proof-go";
export const AUDIT_FILE = ".ontology-atlas/llm-audit.jsonl";

const HANGUL_SYLLABLE = /[가-힣]/;

export function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/** The last line of the audit file as it stood when a request arrived, parsed, or null. */
export function lastAuditLine(vaultPath) {
  let raw = "";
  try {
    raw = fs.readFileSync(path.join(vaultPath, AUDIT_FILE), "utf8");
  } catch {
    return null;
  }
  const lines = raw.split("\n").filter((line) => line.trim());
  if (lines.length === 0) return null;
  try {
    return JSON.parse(lines.at(-1));
  } catch {
    return null;
  }
}

/** What the person typed: the first user message of a chat body. */
export function firstUserText(body) {
  const message = (body?.messages ?? []).find((entry) => entry?.role === "user");
  return typeof message?.content === "string" ? message.content : "";
}

function completion({ marker, message, finishReason }) {
  return {
    id: `chatcmpl-${marker}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: PROOF_MODEL,
    // Fields the app has no use for; carrying the marker, they must never reach the WebView.
    system_fingerprint: `fp-${marker}`,
    x_runner_note: marker,
    choices: [{ index: 0, message, finish_reason: finishReason }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  };
}

/** The tool call a pinned read asks for, with the arguments the local branch accepts. */
export function pinnedReadCall(toolName, slug) {
  const args = toolName === "get_concepts" ? { slugs: [slug], body: "full" } : {};
  return { id: `call_${toolName}`, type: "function", function: { name: toolName, arguments: JSON.stringify(args) } };
}

/** The cited answer, in the language of the question, since the app retries one that is not. */
export function citedAnswer(question, slug) {
  return HANGUL_SYLLABLE.test(question)
    ? `MCP 도구 서버는 에이전트의 도구 호출에 이 폴더의 내용으로 답해요 [[${slug}]].`
    : `The MCP tool server answers an agent's tool calls from this folder [[${slug}]].`;
}

/**
 * The reply to one chat body: the read it pins, else the cited answer, else (after the answer) a
 * hold. Pure, so the script is tested without a socket.
 */
export function scriptedChatReply(body, { slug, marker, answered }) {
  if (answered) return { hold: true };
  const pinned = body?.tool_choice?.function?.name;
  if (typeof pinned === "string" && pinned) {
    return {
      hold: false,
      answers: false,
      response: completion({
        marker,
        message: { role: "assistant", content: null, tool_calls: [pinnedReadCall(pinned, slug)] },
        finishReason: "tool_calls",
      }),
    };
  }
  return {
    hold: false,
    answers: true,
    response: completion({
      marker,
      message: { role: "assistant", content: citedAnswer(firstUserText(body), slug) },
      finishReason: "stop",
    }),
  };
}

/**
 * Starts the runner. `vaultPath` is the throwaway vault: the runner reads its audit file when a
 * request arrives (the line must already be reserved), and writes the hold signal there.
 */
export async function startAgentTurnProvider({ vaultPath, slug, providerMarker, vaultMarker }) {
  const requests = [];
  const held = [];
  let answered = false;

  const server = http.createServer((request, response) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      const raw = Buffer.concat(chunks);
      const text = raw.toString("utf8");
      const auditAtArrival = lastAuditLine(vaultPath);
      const row = {
        method: request.method,
        path: (request.url ?? "").split("?")[0],
        arrivedAtMs: Date.now(),
        bodySha256: sha256Hex(raw),
        bodyChars: text.length,
        authorization: Boolean(request.headers.authorization),
        carriesVaultMarker: text.includes(vaultMarker),
        lastAuditLineAtArrival: auditAtArrival
          ? {
              purpose: auditAtArrival.purpose,
              reserved: !("outcome" in auditAtArrival),
              payloadSha256: auditAtArrival.payloadSha256,
            }
          : null,
      };
      requests.push(row);

      if (request.method === "GET" && row.path.endsWith("/models")) {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ object: "list", data: [{ id: PROOF_MODEL, object: "model", owned_by: "local" }] }));
        return;
      }
      if (row.path.startsWith("/api/")) {
        response.writeHead(404, { "content-type": "text/plain" });
        response.end("not found");
        return;
      }
      if (request.method !== "POST" || !row.path.endsWith("/chat/completions")) {
        response.writeHead(404, { "content-type": "text/plain" });
        response.end("not found");
        return;
      }
      let body = null;
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
      row.toolChoice = body?.tool_choice?.function?.name ?? null;
      row.question = firstUserText(body).slice(0, 200);
      const reply = scriptedChatReply(body, { slug, marker: providerMarker, answered });
      if (reply.hold) {
        row.held = true;
        const hold = { row, closedAtMs: null };
        held.push(hold);
        request.socket.once("close", () => {
          hold.closedAtMs = Date.now();
        });
        fs.writeFileSync(path.join(vaultPath, HOLDING_SIGNAL), String(row.arrivedAtMs));
        return;
      }
      if (reply.answers) answered = true;
      row.answered = reply.answers ? "answer" : "tool-call";
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(reply.response));
    });
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    held,
    /** Ends every held response and closes the socket; called on every exit path. */
    async stop() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
