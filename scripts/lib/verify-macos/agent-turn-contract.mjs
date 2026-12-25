/**
 * What one agent turn and one Stop in the built app must leave behind, read from three places
 * that do not trust each other: the probe's record of the panel and the turn's channel
 * (`src-tauri/src/app_shell/webview_verify/agent_turn_verify.js`), the scripted runner's request log
 * (`agent-turn-provider.mjs`), and the vault's audit file. Every check returns problems as
 * sentences; an absent value is a problem, never a pass.
 */

const AGENT_TURN_VERIFY_PREFIX = "[ontology-atlas-agent-turn-verify] ";

/**
 * Stop during a send drops the connection and finalizes the reserved line within 200 ms
 * (`docs/specs/2026-11-29-app-logic-in-rust.md`, criterion 7). A product budget: the measured
 * values are printed beside it.
 */
export const STOP_BUDGET_MS = 200;

/** The concept the turn reads; the panel is opened on it, so the local branch pins one read. */
export const PROOF_SLUG = "capabilities/mcp-tool-server";

/** The probe's latest state on stdout, unwrapped from the JSON string the app prints. */
export function parseAgentTurnVerifyPayload(stdout) {
  const lines = stdout
    .split(/\r?\n/)
    .filter((line) => line.startsWith(AGENT_TURN_VERIFY_PREFIX))
    .reverse();
  for (const line of lines) {
    try {
      const parsed = JSON.parse(line.slice(AGENT_TURN_VERIFY_PREFIX.length).trim());
      const state = typeof parsed === "string" ? JSON.parse(parsed) : parsed;
      if (state && typeof state === "object" && state.state) return state;
    } catch {
      continue;
    }
  }
  return null;
}

const eventsOf = (turn) => (turn?.events ?? []).map((entry) => JSON.parse(entry.json));

export function validateAnsweredTurn(turn, { slug = PROOF_SLUG } = {}) {
  const problems = [];
  if (!turn) return ["the probe recorded no answered turn"];
  if (turn.status !== "done") problems.push(`the answered turn ended as ${turn.status ?? "nothing"}, not done`);
  if (!turn.toolLines?.some((line) => line.includes("get_concepts"))) {
    problems.push(`the panel drew no get_concepts tool row (rows: ${JSON.stringify(turn.toolLines ?? [])})`);
  }
  if (!turn.answer?.trim()) problems.push("the panel drew no answer");
  if (!turn.citations?.length) problems.push("the answer has no citation chip");
  const events = eventsOf(turn);
  const kinds = events.map((event) => event.kind);
  if (events.length === 0) problems.push("no event of the turn's channel was heard");
  const call = events.find((event) => event.kind === "toolCall");
  if (call?.name !== "get_concepts" || call?.gate !== "read") {
    problems.push(`the first tool call was not a gated get_concepts read (${JSON.stringify(call ?? null)})`);
  }
  if (!events.some((event) => event.kind === "toolResult" && event.name === "get_concepts")) {
    problems.push("no get_concepts toolResult event");
  }
  if (kinds.filter((kind) => kind === "sent").length !== 2) problems.push(`expected two sent events, got ${JSON.stringify(kinds)}`);
  const text = events.find((event) => event.kind === "text");
  if (!text?.paragraphs?.some((paragraph) => paragraph.citations?.includes(slug))) {
    problems.push(`no text event cites ${slug}`);
  }
  if (kinds.at(-1) !== "done") problems.push(`the turn's last event was ${kinds.at(-1) ?? "nothing"}, not done`);
  return problems;
}

export function validateStoppedTurn(turn, stop, { budgetMs = STOP_BUDGET_MS } = {}) {
  const problems = [];
  if (!turn || !stop) return ["the probe recorded no stopped turn"];
  if (turn.status !== "aborted") problems.push(`the stopped turn ended as ${turn.status ?? "nothing"}, not aborted`);
  const kinds = eventsOf(turn).map((event) => event.kind);
  if (kinds.at(-1) !== "cancelled") problems.push(`the stopped turn's last event was ${kinds.at(-1) ?? "nothing"}, not cancelled`);
  if (stop.heldLineReserved !== true) problems.push("the held send's audit line was not a reserved agent line when Stop was pressed");
  if (!stop.finalizedLine || !("outcome" in stop.finalizedLine)) problems.push("the held send's audit line was never finalized");
  if (typeof stop.lineFinalizedMs !== "number") problems.push("no time was measured for the line to be finalized");
  else if (stop.lineFinalizedMs > budgetMs) problems.push(`the line was finalized ${Math.round(stop.lineFinalizedMs)} ms after Stop, over the ${budgetMs} ms budget`);
  if (typeof stop.cancelledEventMs !== "number") problems.push("no cancelled event was heard after Stop");
  return problems;
}

/** The connection drop, timed by the runner against the probe's click, both this computer's clock. */
export function validateConnectionDrop(held, stop, { budgetMs = STOP_BUDGET_MS } = {}) {
  if (held.length !== 1) return { problems: [`expected one held request, got ${held.length}`], droppedMs: null };
  const [hold] = held;
  if (typeof hold.closedAtMs !== "number") return { problems: ["the app never dropped the held connection"], droppedMs: null };
  if (!(hold.row.arrivedAtMs <= stop.clickedAtWallMs)) {
    return { problems: ["Stop was pressed before the held request reached the runner"], droppedMs: null };
  }
  const droppedMs = hold.closedAtMs - stop.clickedAtWallMs;
  return {
    problems: droppedMs > budgetMs ? [`the connection was dropped ${droppedMs} ms after Stop, over the ${budgetMs} ms budget`] : [],
    droppedMs,
  };
}

/**
 * The runner saw exactly this run's requests: one model list, a model check before each of three
 * sends, two answered sends and one held; no key; every line reserved before its request arrived;
 * the tool reply's text reached the runner in the second send only.
 */
export function validateRequests(requests) {
  const problems = [];
  const models = requests.filter((row) => row.method === "GET" && row.path.endsWith("/models"));
  const shows = requests.filter((row) => row.path === "/api/show");
  const chats = requests.filter((row) => row.path.endsWith("/chat/completions"));
  const others = requests.filter((row) => !models.includes(row) && !shows.includes(row) && !chats.includes(row));
  if (models.length !== 1) problems.push(`expected one model list request, got ${models.length}`);
  if (shows.length !== 3) problems.push(`expected three model checks, got ${shows.length}`);
  if (chats.length !== 3) problems.push(`expected three chat requests, got ${chats.length}`);
  if (others.length > 0) problems.push(`unexpected requests: ${others.map((row) => `${row.method} ${row.path}`).join(", ")}`);
  const outcomes = chats.map((row) => row.answered ?? (row.held ? "held" : "none"));
  if (JSON.stringify(outcomes) !== JSON.stringify(["tool-call", "answer", "held"])) {
    problems.push(`chat requests went ${JSON.stringify(outcomes)}, not tool-call, answer, held`);
  }
  if (chats[0]?.toolChoice !== "get_concepts") problems.push(`the first send pinned ${chats[0]?.toolChoice ?? "nothing"}, not get_concepts`);
  if (requests.some((row) => row.authorization)) problems.push("a request carried an authorization header");
  for (const [index, row] of requests.entries()) {
    const line = row.lastAuditLineAtArrival;
    const purpose = row.path.endsWith("/chat/completions") ? "agent" : "verify";
    if (!line || line.reserved !== true || line.purpose !== purpose) {
      problems.push(`request ${index + 1} (${row.method} ${row.path}) arrived without its reserved ${purpose} line last in the audit file`);
    } else if (row.method === "POST" && line.payloadSha256 !== row.bodySha256) {
      problems.push(`request ${index + 1} (${row.path}) does not match the payload its reserved line names`);
    }
  }
  if (chats[0]?.carriesVaultMarker !== false) problems.push("the first send already carried the concept's text");
  if (chats[1]?.carriesVaultMarker !== true) problems.push("the second send did not carry the tool reply's text to the runner");
  return problems;
}

/**
 * The audit lines this run wrote, in order: the connection check, then a model check and an agent
 * line for each send. Every request has its end; the scope of the send that carries the tool reply
 * names the concept, counts its characters and records the reply by hash.
 */
export function validateAuditLines(lines, { host, model, slug = PROOF_SLUG }) {
  const problems = [];
  const purposes = lines.map((line) => line?.purpose);
  const expected = ["verify", "verify", "agent", "verify", "agent", "verify", "agent"];
  if (JSON.stringify(purposes) !== JSON.stringify(expected)) {
    problems.push(`audit purposes were ${JSON.stringify(purposes)}, expected ${JSON.stringify(expected)}`);
  }
  for (const [index, line] of lines.entries()) {
    if (!line || !("outcome" in line)) problems.push(`audit line ${index + 1} was never finalized`);
    else if (line.host !== host) problems.push(`audit line ${index + 1} names host ${line.host}, not ${host}`);
  }
  const agents = lines.filter((line) => line?.purpose === "agent");
  if (agents.length === 3) {
    const [first, second, held] = agents;
    for (const line of agents) {
      if (line.provider !== "local" || line.model !== model) problems.push(`an agent line names ${line.provider}/${line.model}`);
    }
    if (first.outcome !== "ok" || second.outcome !== "ok") problems.push("an answered send's line does not say ok");
    if ((first.toolReplies ?? []).length !== 0 || first.scope?.vaultChars !== 0) {
      problems.push("the first send's line claims vault text before anything was read");
    }
    const reply = (second.toolReplies ?? [])[0];
    if (reply?.tool !== "get_concepts" || !(reply.chars > 0) || !/^[0-9a-f]{64}$/.test(reply.sha256 ?? "")) {
      problems.push(`the second send's line does not record the get_concepts reply (${JSON.stringify(second.toolReplies ?? null)})`);
    }
    if (!(second.scope?.vaultChars > 0) || !second.scope?.nodes?.includes(slug)) {
      problems.push(`the second send's scope does not count ${slug} (${JSON.stringify(second.scope ?? null)})`);
    }
    if (!second.tools?.some((tool) => tool.name === "get_concepts")) problems.push("the second send's line lists no get_concepts call");
    if (held.outcome !== "error" || held.httpStatus !== null) {
      problems.push(`the stopped send's line says ${held.outcome}/${held.httpStatus}, not error with no status`);
    }
  }
  return problems;
}

/** Where a planted string turns up in what the WebView received or drew. */
export function findMarkers({ events, panelHtml }, markers) {
  const found = [];
  for (const [name, marker] of Object.entries(markers)) {
    if (events.some((entry) => entry.json.includes(marker))) found.push(`${name} in a turn event`);
    if ((panelHtml ?? "").includes(marker)) found.push(`${name} in the panel`);
  }
  return found;
}

export function formatStopTimings(stop, droppedMs, budgetMs = STOP_BUDGET_MS) {
  const show = (label, value) =>
    typeof value === "number"
      ? `${label} ${Math.round(value)} ms (budget ${budgetMs} ms, headroom ${value > 0 ? `${(budgetMs / value).toFixed(1)}x` : "unbounded"})`
      : `${label} not measured`;
  return [
    show("connection dropped", droppedMs),
    show("line finalized", stop?.lineFinalizedMs),
    show("cancelled event", stop?.cancelledEventMs),
    show("panel shows stopped", stop?.abortedOnScreenMs),
  ].join("; ");
}
