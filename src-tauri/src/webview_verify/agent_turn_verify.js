(() => {
  const slug = __ATLAS_AGENT_TURN_SLUG__;
  const rootPath = __ATLAS_AGENT_TURN_VAULT__;
  const AUDIT_FILE = ".ontology-atlas/llm-audit.jsonl";
  const HOLDING_SIGNAL = ".ontology-atlas/agent-turn-proof-holding";
  const CAPTURED_SIGNAL = ".ontology-atlas/agent-turn-proof-go";
  const POLL_MS = 100;
  // The Stop clock's resolution: each poll is one file read over IPC.
  const STOP_POLL_MS = 5;
  const STEP_TIMEOUT_MS = 90000;
  const STOP_WATCH_MS = 5000;
  // Without the rail link the address alone moves the router, as the route script does.
  const MAP_LINK_TIMEOUT_MS = 5000;
  const TERMINAL = ["done", "aborted", "failed"];
  const AGENT_EVENT_KINDS = ["sent", "text", "toolCall", "toolResult", "writeHeld", "notice", "done", "cancelled", "error"];
  const QUESTIONS = {
    en: { answer: "What does the MCP tool server do?", stop: "Which files implement it?" },
    ko: { answer: "MCP 도구 서버는 무슨 일을 하나요?", stop: "어떤 파일이 그것을 구현하나요?" },
  };
  const locale = location.pathname.split("/")[1] === "ko" ? "ko" : "en";

  const result = {
    state: "running",
    step: "start",
    reason: "",
    locale,
    slug,
    phase: "setup",
    tap: { installed: false, error: "", events: [] },
    turns: [],
    stop: null,
    panelHtml: "",
  };
  window.__ontologyAtlasAgentTurnVerify = result;

  const internals = window.__TAURI_INTERNALS__;
  // Every message Rust sends the page passes `callbacks.get`, so wrapping it hears the turn's
  // channel without touching the app's code; `invoke` itself is frozen.
  try {
    const read = Map.prototype.get;
    Object.defineProperty(internals.callbacks, "get", {
      configurable: true,
      value(id) {
        const callback = read.call(this, id);
        if (typeof callback !== "function") return callback;
        return (data) => {
          const message = data && typeof data === "object" ? data.message : null;
          if (message && typeof message === "object" && typeof message.seq === "number" && AGENT_EVENT_KINDS.includes(message.kind)) {
            result.tap.events.push({ atMs: performance.now(), json: JSON.stringify(message) });
          }
          return callback(data);
        };
      },
    });
    result.tap.installed = true;
  } catch (error) {
    result.tap.error = String(error);
  }

  const sleep = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
  const visible = (el) => {
    if (!el) return false;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
  };
  const find = (testId, scope) =>
    Array.from((scope || document).querySelectorAll('[data-testid="' + testId + '"]')).find(visible) || null;
  const all = (testId, scope) => Array.from((scope || document).querySelectorAll('[data-testid="' + testId + '"]'));
  const text = (el) => (el ? (el.textContent || "").replace(/\s+/g, " ").trim() : "");

  async function waitFor(step, probe, timeoutMs, intervalMs) {
    result.step = step;
    const started = performance.now();
    for (;;) {
      const value = probe();
      if (value) return value;
      if (performance.now() - started > (timeoutMs || STEP_TIMEOUT_MS)) throw new Error("timed out at " + step);
      await sleep(intervalMs || POLL_MS);
    }
  }

  async function readVaultText(relativePath) {
    try {
      const data = await internals.invoke("read_vault_binary_file", { rootPath, relativePath });
      return new TextDecoder().decode(new Uint8Array(data, 8));
    } catch (_error) {
      return null;
    }
  }

  async function waitForVaultFile(step, relativePath, endedEarly) {
    result.step = step;
    const started = performance.now();
    while (performance.now() - started < STEP_TIMEOUT_MS) {
      if ((await readVaultText(relativePath)) !== null) return true;
      if (endedEarly && endedEarly()) throw new Error("the turn ended before " + step);
      await sleep(POLL_MS);
    }
    throw new Error("timed out at " + step);
  }

  const auditLines = (raw) =>
    (raw || "").split("\n").filter((line) => line.trim()).map((line) => {
      try {
        return JSON.parse(line);
      } catch (_error) {
        return null;
      }
    });

  function setTextareaValue(input, value) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value");
    if (setter && setter.set) setter.set.call(input, value);
    else input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  const lastTurn = () => all("agent-turn").at(-1) || null;

  function describeTurn(turn) {
    return {
      status: turn ? turn.getAttribute("data-turn-status") : null,
      toolLines: all("agent-tool-line", turn).map(text),
      answer: all("agent-answer", turn).map(text).join(" "),
      citations: all("agent-citation-chip", turn).map(text),
      notices: all("agent-notice", turn).map(text),
      footer: text(all("agent-turn-footer", turn)[0]),
    };
  }

  async function openPanelOnConcept() {
    await waitFor("await-local-model", () => {
      const settings = window.__ontologyAtlasAiSettingsVerify;
      if (!settings) return false;
      if (settings.reason === "done") return true;
      if (/gave up|failed|browsers/.test(settings.reason || "")) {
        throw new Error("the local model was not connected: " + settings.step + ": " + settings.reason);
      }
      return false;
    });
    const mapLink = await waitFor(
      "find-map-destination",
      () => Array.from(document.querySelectorAll('[data-testid="app-nav-rail"] a[href*="/topology"]')).find(visible),
      MAP_LINK_TIMEOUT_MS,
    ).catch(() => null);
    if (mapLink) {
      mapLink.click();
      await waitFor("arrive-on-map", () => /\/topology\/?$/.test(location.pathname));
    }
    // The client router reads the address on popstate; a reload would end this script.
    history.replaceState({}, "", "/" + locale + "/topology/?p=" + slug + "&guides=off");
    window.dispatchEvent(new PopStateEvent("popstate"));
    const ask = await waitFor("open-concept", () => find("map-detail-panel-action-ask-agent"));
    ask.click();
    const panel = await waitFor("open-agent-panel", () => find("vault-agent-panel"));
    const stage = () => panel.querySelector("[data-agent-panel-stage]")?.getAttribute("data-agent-panel-stage");
    // The provider is looked up after the panel opens, so `no-key` may show first.
    await waitFor("await-connected-stage", () => stage() === "scope" || stage() === "chat");
    if (stage() === "scope") {
      (await waitFor("accept-scope", () => find("agent-scope-accept"))).click();
    }
    await waitFor("await-chat-stage", () => stage() === "chat");
  }

  async function send(question) {
    const input = await waitFor("await-composer", () => {
      const el = find("vault-agent-input");
      return el && !el.disabled ? el : null;
    });
    setTextareaValue(input, question);
    const button = await waitFor("await-send", () => {
      const el = find("vault-agent-send");
      return el && !el.disabled && input.value === question ? el : null;
    });
    const before = all("agent-turn").length;
    const eventsBefore = result.tap.events.length;
    button.click();
    await waitFor("await-turn", () => all("agent-turn").length > before);
    return eventsBefore;
  }

  async function answeredTurn() {
    const eventsBefore = await send(QUESTIONS[locale].answer);
    await waitFor("await-answer", () => TERMINAL.includes(lastTurn()?.getAttribute("data-turn-status")));
    result.turns.push({ question: QUESTIONS[locale].answer, ...describeTurn(lastTurn()), events: result.tap.events.slice(eventsBefore) });
  }

  async function stoppedTurn() {
    const eventsBefore = await send(QUESTIONS[locale].stop);
    await waitForVaultFile("await-held-send", HOLDING_SIGNAL, () => TERMINAL.includes(lastTurn()?.getAttribute("data-turn-status")));
    const stop = await waitFor("await-stop-control", () => find("vault-agent-stop"));
    const linesBefore = auditLines(await readVaultText(AUDIT_FILE));
    const heldIndex = linesBefore.length - 1;
    const held = linesBefore[heldIndex];
    const measured = {
      heldLineReserved: Boolean(held && held.purpose === "agent" && !("outcome" in held)),
      clickedAtWallMs: Date.now(),
      lineFinalizedMs: null,
      cancelledEventMs: null,
      abortedOnScreenMs: null,
      finalizedLine: null,
    };
    const clickedAt = performance.now();
    stop.click();
    result.step = "watch-stop";
    while (performance.now() - clickedAt < STOP_WATCH_MS) {
      if (measured.lineFinalizedMs === null) {
        const line = auditLines(await readVaultText(AUDIT_FILE))[heldIndex];
        if (line && "outcome" in line) {
          measured.lineFinalizedMs = performance.now() - clickedAt;
          measured.finalizedLine = line;
        }
      }
      if (measured.cancelledEventMs === null) {
        const cancelled = result.tap.events.slice(eventsBefore).find((entry) => entry.atMs >= clickedAt && JSON.parse(entry.json).kind === "cancelled");
        if (cancelled) measured.cancelledEventMs = cancelled.atMs - clickedAt;
      }
      if (measured.abortedOnScreenMs === null && lastTurn()?.getAttribute("data-turn-status") === "aborted") {
        measured.abortedOnScreenMs = performance.now() - clickedAt;
      }
      if (measured.lineFinalizedMs !== null && measured.cancelledEventMs !== null && measured.abortedOnScreenMs !== null) break;
      await sleep(STOP_POLL_MS);
    }
    result.stop = measured;
    result.turns.push({ question: QUESTIONS[locale].stop, ...describeTurn(lastTurn()), events: result.tap.events.slice(eventsBefore) });
  }

  void (async () => {
    await openPanelOnConcept();
    result.phase = "answering";
    await answeredTurn();
    // The verifier photographs the answered turn, then writes the signal this waits for.
    result.phase = "answered";
    await waitForVaultFile("await-capture", CAPTURED_SIGNAL);
    result.phase = "stopping";
    await stoppedTurn();
    result.panelHtml = (find("vault-agent-panel") || {}).outerHTML || "";
    result.phase = "ended";
    result.step = "end";
    result.state = "done";
  })().catch((error) => {
    result.panelHtml = (find("vault-agent-panel") || {}).outerHTML || "";
    result.reason = String(error && error.message ? error.message : error);
    result.state = "failed";
  });
})()
