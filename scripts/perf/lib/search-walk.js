// The page probe's name-search part (the perf build puts it before `page-probe.js` in the same script).
// It times each keystroke typed into the palette from its input event to the rows drawn for it, the
// bridge round trip alone, and the longest frame gap while a snapshot of the folder is sent. It reads
// the app from outside, its bridge through `fetch` and its list through a MutationObserver, so it needs
// nothing of the app's own and measures any build whose palette asks `open_vault_search`.
// WebKit rounds `performance.now()` to 1 ms, so every time here is a whole number of milliseconds.
(() => {
  if (window.__perfSearch) return;
  const now = () => performance.now();
  const SEARCH = 'open_vault_search';
  const RANK_PROJECTS = 'open_vault_rank_projects';
  const SNAPSHOT = 'open_vault_snapshot';
  const FIELD = '[role="dialog"] [role="combobox"]';
  const LIST = '[role="dialog"] [role="listbox"]';
  /** Past this with no answer, a keystroke counts as unanswered. */
  const ANSWER_CAP_MS = 2000;
  /** An answer that changes the list commits within these; later commits are not this answer's. */
  const COMMIT_FRAMES = 3;
  const SNAPSHOT_KEEP = 200;

  const snapshots = [];
  let calls = [];
  let walking = false;
  let samples = null;

  // Tauri's bridge object is read-only, but every command is a `fetch` of `ipc://localhost/<command>`.
  const rawFetch = window.fetch.bind(window);
  const commandOf = (input) => /^(?:ipc:\/\/localhost|https?:\/\/ipc\.localhost)\/(open_vault_\w+)$/.exec(String(input?.url ?? input))?.[1] ?? null;
  const timed = (call, input, init) =>
    rawFetch(input, init).then(
      (response) => {
        const read = response.json.bind(response);
        call.ok = response.headers.get('Tauri-Response') === 'ok';
        // The promise the app awaits settles right after the body is parsed.
        Object.defineProperty(response, 'json', {
          value: () => read().finally(() => {
            call.end = now();
          }),
        });
        return response;
      },
      (error) => {
        call.end = now();
        throw error;
      },
    );
  window.fetch = (input, init) => {
    const command = commandOf(input);
    if (command === SNAPSHOT) {
      const sent = { start: now(), end: null, ok: null, bytes: init?.body?.byteLength ?? null, longestGap: 0 };
      snapshots.push(sent);
      if (snapshots.length > SNAPSHOT_KEEP) snapshots.shift();
      return timed(sent, input, init);
    }
    if (!walking || (command !== SEARCH && command !== RANK_PROJECTS)) return rawFetch(input, init);
    const call = { command, query: command === SEARCH ? JSON.parse(init.body).request.query : null, start: now(), end: null, ok: null };
    calls.push(call);
    return timed(call, input, init);
  };

  /**
   * One gap between two frames, from the probe's frame loop. A send's encoding runs in the task that
   * calls `fetch`, so the gap holding that call holds the encoding too.
   */
  const frame = (from, to) => {
    for (let at = snapshots.length - 1; at >= 0; at -= 1) {
      const sent = snapshots[at];
      if (sent.end !== null && sent.end < from) break;
      if (sent.start <= to) sent.longestGap = Math.max(sent.longestGap, to - from);
    }
  };

  /** The bridge calls `query` caused, once every one has been answered; null until then. */
  function answerTo(query) {
    const search = calls.find((call) => call.command === SEARCH && call.query === query && call.end !== null && call.ok);
    // The palette swaps concepts and projects in together, so its rows wait for both.
    if (!search || calls.some((call) => call.command === RANK_PROJECTS && call.end === null)) return null;
    return { invokeMs: search.end - search.start, at: Math.max(...calls.filter((call) => call.ok).map((call) => call.end)) };
  }

  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;

  async function type(query, { nextFrame }) {
    const field = document.querySelector(FIELD);
    const list = document.querySelector(LIST);
    if (!field || !list) throw new Error('the palette closed while it was typed in');
    calls = [];
    const commits = [];
    const observer = new MutationObserver(() => commits.push(now()));
    observer.observe(list, { subtree: true, childList: true, characterData: true, attributes: true });
    const typed = now();
    setValue.call(field, query);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    let answer = answerTo(query);
    while (answer === null && now() - typed < ANSWER_CAP_MS) {
      await nextFrame();
      answer = answerTo(query);
    }
    if (answer === null) {
      observer.disconnect();
      return { query, rowsMs: null, invokeMs: null, unchanged: false };
    }
    const drawn = () => commits.find((at) => at >= answer.at);
    for (let frames = 0; drawn() === undefined && frames < COMMIT_FRAMES; frames += 1) await nextFrame();
    observer.disconnect();
    // No commit after the answer: the list already showed these rows, so the answer's time stands.
    const rowsAt = drawn() ?? answer.at;
    return { query, rowsMs: rowsAt - typed, invokeMs: answer.invokeMs, unchanged: drawn() === undefined };
  }

  /** Opens the palette from the map's search button, types `queries` in turn and closes it. */
  async function walk(queries, tools) {
    const opener = document.querySelector('[data-testid="topology-concept-search"]');
    if (!opener) throw new Error('no search button on the map');
    walking = true;
    samples = [];
    try {
      opener.click();
      if (!await tools.until(() => document.querySelector(FIELD) && document.querySelector(LIST), 10000, 'the palette')) return;
      await tools.wait(1000);
      for (const query of queries) {
        if (document.querySelector(FIELD)?.value === query) continue;
        samples.push(await type(query, tools));
        await tools.nextFrame();
      }
      document.querySelector('[data-testid="global-search-close"]')?.click();
    } finally {
      walking = false;
    }
  }

  const read = () => ({
    samples,
    snapshots: snapshots.map((sent) => ({
      at: Math.round(sent.start),
      ms: sent.end === null ? null : Math.round(sent.end - sent.start),
      ok: sent.ok,
      bytes: sent.bytes,
      longestGapMs: Math.round(sent.longestGap),
    })),
  });

  window.__perfSearch = { frame, walk, read };
})();
