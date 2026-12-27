(() => {
  const result = {
    attempted: true,
    step: "start",
    reason: "scheduled",
    sectionOpen: false,
    sheetOpen: false,
    agent: "",
    installClicked: false,
    installStates: [],
    attempts: 0
  };
  window.__ontologyAtlasAgentInstallVerify = result;

  const MAX_ATTEMPTS = 220;
  const visible = (el) => {
    if (!el) return false;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== "none" &&
      style.visibility !== "hidden" &&
      Number(style.opacity || "1") > 0.01 &&
      rect.width > 0 &&
      rect.height > 0;
  };
  const find = (testId) =>
    Array.from(document.querySelectorAll('[data-testid="' + testId + '"]')).find(visible) || null;
  const tried = new Set();

  // Records only the states that reached render, not events that merely arrived.
  const sample = () => {
    const install = find("agents-connect-install");
    const state = install ? install.getAttribute("data-install") || "" : "";
    if (state && result.installStates[result.installStates.length - 1] !== state) {
      result.installStates.push(state);
    }
  };

  const step = (attempt) => {
    result.attempts = attempt;
    const again = (delay) => window.setTimeout(() => step(attempt + 1), delay || 250);
    if (attempt >= MAX_ATTEMPTS) {
      result.reason = "gave up at " + result.step + ": " + result.reason;
      return;
    }

    if (result.installClicked) {
      sample();
      result.step = "watching-install";
      result.reason = "sampling the install step";
      again(500);
      return;
    }

    if (!find("agents-chat")) {
      result.step = "reach-agents-destination";
      result.reason = "not on the Agents destination (run with ONTOLOGY_ATLAS_VERIFY_ROUTE=/ko/agents/)";
      again(400);
      return;
    }
    result.sectionOpen = true;

    const sheet = find("agents-connect");
    result.sheetOpen = !!sheet;
    if (sheet) {
      const install = find("agents-connect-install");
      if (install && install.getAttribute("data-install") === "app") {
        const press = find("agents-connect-install-press");
        result.step = "install";
        // Disabled until the command it runs is on screen.
        if (!press || press.disabled) { result.reason = "the install command is not shown yet"; again(400); return; }
        sample();
        result.installClicked = true;
        press.click();
        again(500);
        return;
      }
      result.step = "close-sheet";
      const close = sheet.querySelector('[data-testid$="-close"]');
      if (close) close.click();
      again(500);
      return;
    }

    const list = find("agents-not-here");
    const cells = list ? Array.from(list.querySelectorAll("button")).filter(visible) : [];
    // The last cell is for an agent the list does not hold.
    const cell = cells.slice(0, -1).find((one) => !tried.has(one.getAttribute("data-testid")));
    if (!cell) {
      result.step = cells.length ? "nothing-to-install" : "find-agents";
      result.reason = cells.length ? "Atlas installs none of the agents that are missing here" : "the agents that are missing here are not listed yet";
      if (!cells.length) again(400);
      return;
    }
    result.step = "open-sheet";
    result.agent = cell.textContent || "";
    tried.add(cell.getAttribute("data-testid"));
    cell.click();
    again(600);
  };

  step(0);
})()
