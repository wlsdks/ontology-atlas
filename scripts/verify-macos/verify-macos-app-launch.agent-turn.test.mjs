import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  findMarkers,
  parseAgentTurnVerifyPayload,
  validateAnsweredTurn,
  validateAuditLines,
  validateConnectionDrop,
  validateRequests,
  validateStoppedTurn,
} from "../lib/verify-macos/agent-turn-contract.mjs";
import { CAPTURED_SIGNAL, HOLDING_SIGNAL, citedAnswer, scriptedChatReply, startAgentTurnProvider } from "../lib/verify-macos/agent-turn-provider.mjs";
import { parseArgs, parseLsappinfoPid, sameIdentifierPids, withPlantedLine } from "./verify-agent-turn-in-app.mjs";

const SLUG = "capabilities/mcp-tool-server";
const PROBE = fs.readFileSync(new URL("../../src-tauri/src/app_shell/webview_verify/agent_turn_verify.js", import.meta.url), "utf8");
const event = (body) => ({ atMs: 0, json: JSON.stringify(body) });

const ANSWERED = {
  status: "done",
  toolLines: ["get_concepts 1 slugs6,153 chars"],
  answer: "The MCP tool server answers.",
  citations: [SLUG],
  events: [
    event({ seq: 1, kind: "sent" }),
    event({ seq: 2, kind: "toolCall", name: "get_concepts", gate: "read" }),
    event({ seq: 3, kind: "toolResult", name: "get_concepts", outcome: "ok" }),
    event({ seq: 4, kind: "sent" }),
    event({ seq: 5, kind: "text", paragraphs: [{ text: "The MCP tool server answers.", citations: [SLUG] }] }),
    event({ seq: 6, kind: "done" }),
  ],
};

const STOPPED = { status: "aborted", events: [event({ seq: 1, kind: "cancelled" })] };
const STOP = { heldLineReserved: true, clickedAtWallMs: 1000, lineFinalizedMs: 2, cancelledEventMs: 5, abortedOnScreenMs: 7, finalizedLine: { outcome: "error" } };

const reserved = (purpose, sha) => ({ purpose, reserved: true, payloadSha256: sha });
const REQUESTS = [
  { method: "GET", path: "/v1/models", lastAuditLineAtArrival: reserved("verify", "x"), bodySha256: "e" },
  { method: "POST", path: "/api/show", lastAuditLineAtArrival: reserved("verify", "s1"), bodySha256: "s1" },
  { method: "POST", path: "/v1/chat/completions", answered: "tool-call", toolChoice: "get_concepts", carriesVaultMarker: false, lastAuditLineAtArrival: reserved("agent", "c1"), bodySha256: "c1" },
  { method: "POST", path: "/api/show", lastAuditLineAtArrival: reserved("verify", "s2"), bodySha256: "s2" },
  { method: "POST", path: "/v1/chat/completions", answered: "answer", carriesVaultMarker: true, lastAuditLineAtArrival: reserved("agent", "c2"), bodySha256: "c2" },
  { method: "POST", path: "/api/show", lastAuditLineAtArrival: reserved("verify", "s3"), bodySha256: "s3" },
  { method: "POST", path: "/v1/chat/completions", held: true, carriesVaultMarker: false, lastAuditLineAtArrival: reserved("agent", "c3"), bodySha256: "c3" },
];

const HOST = "127.0.0.1:5000";
const line = (purpose, extra = {}) => ({ purpose, host: HOST, provider: "local", model: "m", outcome: "ok", httpStatus: 200, ...extra });
const AUDIT = [
  line("verify"),
  line("verify", { outcome: "error", httpStatus: 404 }),
  line("agent", { scope: { nodes: [], vaultChars: 0 }, tools: [] }),
  line("verify", { outcome: "error", httpStatus: 404 }),
  line("agent", { scope: { nodes: [SLUG], vaultChars: 6153 }, tools: [{ name: "get_concepts", target: "1 slugs" }], toolReplies: [{ tool: "get_concepts", chars: 6100, sha256: "a".repeat(64) }] }),
  line("verify", { outcome: "error", httpStatus: 404 }),
  line("agent", { scope: { nodes: [], vaultChars: 0 }, tools: [], outcome: "error", httpStatus: null }),
];

test("a recorded run that did everything passes every check", () => {
  assert.deepEqual(validateAnsweredTurn(ANSWERED), []);
  assert.deepEqual(validateStoppedTurn(STOPPED, STOP), []);
  assert.deepEqual(validateRequests(REQUESTS), []);
  assert.deepEqual(validateAuditLines(AUDIT, { host: HOST, model: "m" }), []);
  assert.deepEqual(validateConnectionDrop([{ row: { arrivedAtMs: 900 }, closedAtMs: 1001 }], STOP), { problems: [], droppedMs: 1 });
});

test("each missing piece of the run is named, never passed", () => {
  assert.match(validateAnsweredTurn({ ...ANSWERED, citations: [] }).join(), /no citation chip/);
  assert.match(validateAnsweredTurn({ ...ANSWERED, events: [] }).join(), /no event of the turn's channel/);
  assert.match(validateAnsweredTurn(undefined).join(), /no answered turn/);
  assert.match(validateStoppedTurn(STOPPED, { ...STOP, lineFinalizedMs: 450 }).join(), /over the 200 ms budget/);
  assert.match(validateStoppedTurn(STOPPED, { ...STOP, finalizedLine: null }).join(), /never finalized/);
  assert.match(validateConnectionDrop([{ row: { arrivedAtMs: 900 }, closedAtMs: null }], STOP).problems.join(), /never dropped/);
  assert.match(validateConnectionDrop([{ row: { arrivedAtMs: 1100 }, closedAtMs: 1200 }], STOP).problems.join(), /before the held request/);
  assert.match(validateRequests(REQUESTS.slice(1)).join(), /one model list request/);
  assert.match(validateRequests(REQUESTS.map((row, index) => (index === 4 ? { ...row, carriesVaultMarker: false } : row))).join(), /did not carry the tool reply/);
  assert.match(validateRequests(REQUESTS.map((row, index) => (index === 2 ? { ...row, lastAuditLineAtArrival: { ...row.lastAuditLineAtArrival, reserved: false } } : row))).join(), /without its reserved agent line/);
  assert.match(validateRequests([...REQUESTS, { ...REQUESTS[0], authorization: true }]).join(), /authorization header/);
  assert.match(validateAuditLines(AUDIT.slice(0, 6), { host: HOST, model: "m" }).join(), /audit purposes/);
  assert.match(validateAuditLines(AUDIT.map((entry, index) => (index === 4 ? { ...entry, toolReplies: [] } : entry)), { host: HOST, model: "m" }).join(), /does not record the get_concepts reply/);
});

test("a planted marker is found in a turn event or the panel", () => {
  const markers = { vaultMarker: "VAULT-1", providerMarker: "RUNNER-1" };
  assert.deepEqual(findMarkers({ events: ANSWERED.events, panelHtml: "<div>answer</div>" }, markers), []);
  assert.deepEqual(
    findMarkers({ events: [event({ kind: "toolResult", summary: "VAULT-1" })], panelHtml: "<p>RUNNER-1</p>" }, markers),
    ["vaultMarker in a turn event", "providerMarker in the panel"],
  );
});

test("the probe's state is read through the app's JSON-string wrapping", () => {
  const state = { state: "done", phase: "ended", turns: [] };
  const stdout = `noise\n[ontology-atlas-agent-turn-verify] ${JSON.stringify(JSON.stringify({ state: "running" }))}\n[ontology-atlas-agent-turn-verify] ${JSON.stringify(JSON.stringify(state))}\n`;
  assert.deepEqual(parseAgentTurnVerifyPayload(stdout), state);
  assert.equal(parseAgentTurnVerifyPayload("nothing"), null);
});

test("the runner answers the pinned read, then a cited answer in the question's language, then holds", () => {
  const read = scriptedChatReply({ tool_choice: { function: { name: "get_concepts" } } }, { slug: SLUG, marker: "M", answered: false });
  const call = read.response.choices[0].message.tool_calls[0];
  assert.equal(call.function.name, "get_concepts");
  assert.deepEqual(JSON.parse(call.function.arguments), { slugs: [SLUG], body: "full" });
  const answer = scriptedChatReply({ messages: [{ role: "user", content: "What is it?" }] }, { slug: SLUG, marker: "M", answered: false });
  assert.equal(answer.answers, true);
  assert.match(answer.response.choices[0].message.content, /\[\[capabilities\/mcp-tool-server\]\]/);
  assert.match(citedAnswer("무엇인가요?", SLUG), /[가-힣]/);
  assert.deepEqual(scriptedChatReply({}, { slug: SLUG, marker: "M", answered: true }), { hold: true });
});

test("the runner logs what it saw and writes the hold signal into the vault", async (t) => {
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), "agent-turn-provider-"));
  t.after(() => fs.rmSync(vault, { recursive: true, force: true }));
  fs.mkdirSync(path.join(vault, ".ontology-atlas"));
  fs.writeFileSync(path.join(vault, ".ontology-atlas", "llm-audit.jsonl"), `${JSON.stringify({ purpose: "agent", payloadSha256: "abc" })}\n`);
  const provider = await startAgentTurnProvider({ vaultPath: vault, slug: SLUG, providerMarker: "RUNNER-1", vaultMarker: "VAULT-1" });
  t.after(() => provider.stop());
  const post = (body) =>
    new Promise((resolve, reject) => {
      const request = http.request(`${provider.baseUrl}/v1/chat/completions`, { method: "POST" }, (response) => {
        let text = "";
        response.on("data", (chunk) => (text += chunk));
        response.on("end", () => resolve(JSON.parse(text)));
      });
      request.on("error", reject);
      request.end(JSON.stringify(body));
    });
  const answered = await post({ messages: [{ role: "user", content: "VAULT-1 q" }] });
  assert.match(answered.choices[0].message.content, /\[\[capabilities\/mcp-tool-server\]\]/);
  const held = http.request(`${provider.baseUrl}/v1/chat/completions`, { method: "POST" });
  held.on("error", () => {});
  held.end("{}");
  await new Promise((resolve) => {
    const look = () => (fs.existsSync(path.join(vault, HOLDING_SIGNAL)) ? resolve() : setImmediate(look));
    look();
  });
  held.destroy();
  assert.deepEqual(
    provider.requests.map((row) => [row.answered ?? (row.held ? "held" : "none"), row.carriesVaultMarker, row.lastAuditLineAtArrival.reserved]),
    [["answer", true, true], ["held", false, true]],
  );
});

test("the planted line sits in the body's second paragraph, inside the tool reply's cut", () => {
  const planted = withPlantedLine("---\nslug: a\n---\n\nFirst paragraph.\n\n## Next\nmore\n", "MARK");
  assert.equal(planted, "---\nslug: a\n---\n\nFirst paragraph.\n\nVerification note: MARK\n\n## Next\nmore\n");
  assert.throws(() => withPlantedLine("no frontmatter", "MARK"), /frontmatter/);
});

test("the driver takes a locale and an app path, and the probe uses the driver's signal files", () => {
  assert.deepEqual(parseArgs(["--locale=ko", "/tmp/A.app"]).locales, ["ko"]);
  assert.deepEqual(parseArgs([]).locales, ["en", "ko"]);
  assert.equal(parseArgs(["/tmp/A.app"]).appPath, "/tmp/A.app");
  assert.throws(() => parseArgs(["--locale=ja"]), /en or ko/);
  assert.throws(() => parseArgs(["--kill-existing"]), /unknown option/);
  for (const file of [HOLDING_SIGNAL, CAPTURED_SIGNAL]) assert.ok(PROBE.includes(`"${file}"`), file);
});

test("only an app under the bundle's own identifier blocks the launch", () => {
  assert.equal(parseLsappinfoPid('"pid"=97974'), 97974);
  assert.equal(parseLsappinfoPid(""), null);
  const lists = { "dev.example.app": [10], "dev.example.app.verify": [] };
  const probe = (bundleIdentifier, byPath = []) =>
    sameIdentifierPids({ bundleIdentifier, executablePath: "/x" }, { byIdentifier: (id) => lists[id] ?? [], byExecutable: () => byPath });
  assert.deepEqual(probe("dev.example.app.verify"), []);
  assert.deepEqual(probe("dev.example.app"), [10]);
  assert.deepEqual(probe("dev.example.app.verify", [20]), [20]);
});
