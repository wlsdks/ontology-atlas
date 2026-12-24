// One saved file, followed through a real page: what is edited, what the page did about it until it
// was quiet again, and the table of it. `perf-edit.mjs` opens the browser and drives this.

export const EDIT_KINDS = ['body', 'title', 'link', 'add', 'delete'];
const SHAPES = ['all', 'key', 'linked'];
const USAGE =
  'usage: pnpm perf:edit -- [--files=2000 ...] [--edit=body|title|link|add|delete ...] [--runs=9] [--shape=all] [--before=<built app folder>] [--out=<json>] [--trace] [--all]';

export function parseEditArgs(argv) {
  const options = { files: [], edits: [], runs: 9, shape: 'all', before: null, out: null, trace: false, all: false };
  for (const arg of argv) {
    if (arg === '--') continue;
    const [key, value] = arg.replace(/^--/, '').split('=');
    if (key === 'files') options.files.push(wholeNumber(value, '--files'));
    else if (key === 'edit' && EDIT_KINDS.includes(value)) options.edits.push(value);
    else if (key === 'runs') options.runs = wholeNumber(value, '--runs');
    else if (key === 'shape' && SHAPES.includes(value)) options.shape = value;
    else if (key === 'before' && value) options.before = value;
    else if (key === 'out' && value) options.out = value;
    else if (arg === '--trace') options.trace = true;
    else if (arg === '--all') options.all = true;
    else throw new Error(`unknown argument: ${arg}\n${USAGE}`);
  }
  if (options.files.length === 0) options.files = [2000];
  if (options.edits.length === 0) options.edits = [...EDIT_KINDS];
  return options;
}

function wholeNumber(value, flag) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) throw new Error(`${flag} takes a whole number above 0, got "${value}"`);
  return number;
}

const capabilityPaths = (files) =>
  Object.keys(files).filter((path) => path.startsWith('capabilities/')).sort();

const addedPath = (run) => `capabilities/measured-${run}.md`;

/**
 * Edit number `run` of `kind` on the folder `files`: `{ path, text }`, or `{ path, text: null }`
 * for a removal. Each run edits another file. `add` writes a new concept and `delete` removes the
 * one `add` wrote for the same run, so the folder is its own size again after the pair.
 */
export function editOf(files, kind, run) {
  if (kind === 'delete') return { path: addedPath(run), text: null };
  const paths = capabilityPaths(files);
  if (paths.length < 2) throw new Error('the folder holds no two capabilities to edit');
  const at = (run * 7) % paths.length;
  const slug = (path) => path.replace(/\.md$/, '');
  if (kind === 'add') {
    const title = `Measured ability ${run}`;
    const domain = /^domain: (.*)$/m.exec(files[paths[at]])?.[1] ?? 'domains/dom-0';
    const uid = `00000000-0000-4000-8000-${String(run).padStart(12, '0')}`;
    const text = `---\nuid: ${uid}\nkind: capability\ntitle: ${title}\ndomain: ${domain}\n---\n\n# ${title}\n\nWritten while the map was open.\n`;
    return { path: addedPath(run), text };
  }
  const path = paths[at];
  const text = files[path];
  if (kind === 'body') return { path, text: `${text}\nOne more line, run ${run}.\n` };
  if (kind === 'title') {
    // The display name too, which is what the map draws.
    const name = `Renamed ability ${run}`;
    return { path, text: text.replace(/^title: .*$/m, `title: ${name}`).replace(/^display_en: .*$/m, `display_en: ${name}`) };
  }
  const target = slug(paths[(at + 1 + (run % (paths.length - 1))) % paths.length]);
  const line = `depends_on: [${target}]`;
  const linked = /^depends_on: .*$/m.test(text)
    ? text.replace(/^depends_on: .*$/m, line)
    : text.replace('---\n', `---\n${line}\n`);
  return { path, text: linked };
}

/** The paths one history walk answers. A build whose page still asked Git for paths is measured by it. */
const GIT_WALK_PATHS = 512;

/** The folder's notes and the code they cite, which the probe makes up dates for. */
export function datedPathsOf(files) {
  const cited = Object.values(files).map((text) => /^path: (.*)$/m.exec(text)?.[1]);
  return { documents: Object.keys(files), cited: [...new Set(cited.filter(Boolean))] };
}

/**
 * Runs in the page before its scripts, after the faked runtime: answers what that runtime leaves
 * unanswered as a repository with a history does, and counts every native call with the bytes it
 * carries, every map build and swap, every long task and the gaps between frames.
 * `window.__editProbe.save(root, path, text)` starts a fresh count and changes one file.
 */
export function installEditProbe({ dayMs, startedAt, paths, frameMs }) {
  const internals = window.__TAURI_INTERNALS__;
  if (!internals) return;
  const fake = internals.invoke.bind(internals);
  const edited = new Set();
  let pending = 0;
  let counts = emptyCounts(performance.now());

  function emptyCounts(now) {
    return {
      savedAt: now, lastEventAt: now, calls: {}, rejected: {}, bytes: {}, gitPaths: 0,
      built: 0, drawn: 0, drawnMs: 0, frames: 0, stillMs: 0, behindMs: 0, longTaskMs: 0, longestTaskMs: 0, longestGapMs: 0, trace: [],
    };
  }
  const touch = () => { counts.lastEventAt = performance.now(); };
  /** A stable number from a path, so each run dates the same file the same way. */
  const spread = (text) => {
    let hash = 7;
    for (let at = 0; at < text.length; at += 1) hash = (hash * 31 + text.charCodeAt(at)) >>> 0;
    return hash;
  };
  const daysAgo = (days) => new Date(startedAt - days * dayMs).toISOString();
  // A concept is 20 to 139 days old; its code is older, except for one path in ten, which moved since.
  const dated = (path, isCode) => ({
    path,
    exists: true,
    isDir: false,
    lastChangedAt: daysAgo(isCode ? (spread(path) % 10 === 0 ? 1 : 200) : 20 + (spread(path) % 120)),
    lastCommit: (spread(path) >>> 0).toString(16).padStart(40, '0'),
  });
  const datedAll = (args) => [
    ...(args.repoPaths ?? []).map((path) => dated(path, true)),
    ...(args.vaultPaths ?? []).map((path) => dated(path, false)),
  ];
  const changesOf = (list, isCode) => Object.fromEntries(list.map((path) => [path, dated(path, isCode)]));
  const changes = { documents: changesOf(paths.documents, false), cited: changesOf(paths.cited, true) };
  /**
   * A build that asks Rust about the folder it holds is answered from this history. The program that
   * answers is given it once, as Rust reads Git itself: sent with each question it would cost the page
   * more than the question.
   */
  const tellHistory = async (opened) => {
    await window.__askOpenFolder(JSON.stringify({ command: 'open_vault_history', openId: opened.openId, history: changes }));
    return opened;
  };
  const isAboutHistory = (command) => command === 'open_vault_evidence_states' || command === 'open_vault_doc_dates';
  // What a build before that asked of Git itself; kept for `--before`.
  const answers = {
    git_paths_last_change: datedAll,
    git_dates_since: (args) => ({ history: 'measured', reset: false, rows: datedAll(args).map((row) => ({ ...row, document: row.path.endsWith('.md'), stamp: 'measured' })) }),
    git_evidence_text_pairs: (args) =>
      args.pairs.map(({ path, commit }) => ({ path, commit, before: `export const one = 1; // ${path}`, after: `export const two = 2; // ${path}` })),
    git_diff: () => ({
      count: edited.size,
      files: [...edited].map((path) => ({ path, status: 'modified', kind: null, slug: path.replace(/\.md$/, ''), renamedFrom: null })),
      diff: '', truncated: false, summary: '', counts: { added: 0, modified: edited.size, deleted: 0, renamed: 0, total: edited.size },
    }),
  };
  const sizeOf = (args) => {
    if (ArrayBuffer.isView(args) || args instanceof ArrayBuffer) return args.byteLength;
    try {
      return JSON.stringify(args ?? null).length;
    } catch {
      return 0;
    }
  };
  internals.invoke = (command, args = {}, options) => {
    const into = counts;
    // A map request names its view in byte 0; view 10 is the model a layout is made from.
    const called = command === 'open_vault_layout' && ArrayBuffer.isView(args) && args[0] === 10 ? 'open_vault_layout model' : command;
    into.calls[called] = (into.calls[called] ?? 0) + 1;
    into.bytes[command] = (into.bytes[command] ?? 0) + sizeOf(args);
    if (command === 'git_paths_last_change' || command === 'git_dates_since') {
      into.gitPaths += (args.repoPaths?.length ?? 0) + (args.vaultPaths?.length ?? 0);
    }
    const asked = { what: args.question?.ask ?? args.question?.list ?? args.question?.type ?? args.ask?.type, command: called, from: performance.now() - into.savedAt };
    into.trace.push(asked);
    touch();
    pending += 1;
    const asksFake = () => fake(command, isAboutHistory(command) ? { ...args, uncommitted: [...edited] } : args, options);
    const answered = command in answers
      ? new Promise((resolve) => setTimeout(() => resolve(answers[command](args)), 0))
      : command === 'open_vault_start' ? asksFake().then(tellHistory) : asksFake();
    return answered.catch((error) => {
      into.rejected[command] = (into.rejected[command] ?? 0) + 1;
      throw error;
    }).finally(() => {
      asked.to = performance.now() - into.savedAt;
      pending -= 1;
      touch();
    });
  };

  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.name === 'layoutRequested') counts.built += 1;
      else if (entry.name === 'layoutDrawn') {
        counts.drawn += 1;
        counts.drawnMs = entry.startTime - counts.savedAt;
      } else continue;
      touch();
    }
  }).observe({ type: 'mark', buffered: true });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      // The save's own task began just before it.
      if (entry.startTime + entry.duration < counts.savedAt) continue;
      counts.longTaskMs += entry.duration;
      counts.longestTaskMs = Math.max(counts.longestTaskMs, entry.duration);
      counts.lastEventAt = Math.max(counts.lastEventAt, entry.startTime + entry.duration);
    }
  }).observe({ type: 'longtask', buffered: false });
  // The map clears its canvas once for each frame it draws and not at all once it is still.
  let painted = false;
  const clearRect = CanvasRenderingContext2D.prototype.clearRect;
  CanvasRenderingContext2D.prototype.clearRect = function noted(...box) {
    painted = true;
    return clearRect.apply(this, box);
  };
  let lastFrameAt = performance.now();
  const frame = (now) => {
    if (now >= counts.savedAt) {
      const gap = now - Math.max(lastFrameAt, counts.savedAt);
      counts.longestGapMs = Math.max(counts.longestGapMs, now - lastFrameAt);
      if (gap > 1.5 * frameMs) counts.behindMs += gap - frameMs;
      if (painted) {
        counts.frames += 1;
        counts.stillMs = now - counts.savedAt;
        touch();
      }
    }
    painted = false;
    lastFrameAt = now;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  window.__editProbe = {
    save(root, path, text) {
      counts = emptyCounts(performance.now());
      if (text === null) {
        edited.delete(path);
        window.__desktopFake.remove(root, path);
      } else {
        edited.add(path);
        window.__desktopFake.write(root, path, text);
      }
    },
    /** Quiet: nothing asked of the native side is unanswered, and nothing happened for `quietMs`. */
    isQuiet: (quietMs) => pending === 0 && performance.now() - counts.lastEventAt >= quietMs,
    read: () => ({ ...counts, settledMs: counts.lastEventAt - counts.savedAt }),
  };
}

const total = (counts) => Object.values(counts).reduce((sum, value) => sum + value, 0);
const matching = (counts, test) => total(Object.fromEntries(Object.entries(counts).filter(([name]) => test(name))));

/** One save as the table's figures. `history walks` is what Git is started for: one walk per 512 paths of a call. */
export function figuresOf(sample) {
  return {
    'map builds started': sample.built,
    'map worlds swapped in': sample.drawn,
    'layout requests to Rust': sample.calls.open_vault_layout ?? 0,
    'map model requests to Rust': sample.calls['open_vault_layout model'] ?? 0,
    'git_* calls': matching(sample.calls, (name) => name.startsWith('git_')),
    'paths the page asks Git to date': sample.gitPaths,
    'history walks asked for':
      (sample.calls.git_paths_last_change ?? 0) + Math.ceil((sample.calls.git_dates_since ? sample.gitPaths : 0) / GIT_WALK_PATHS),
    'all native calls': total(sample.calls),
    'all bytes sent': total(sample.bytes),
    'save to drawn map, ms': sample.drawnMs,
    'save to still map, ms': sample.stillMs,
    'frames the map drew': sample.frames,
    'late for the next frame, ms': sample.behindMs,
    'main thread blocked, ms': sample.longTaskMs,
    'longest task, ms': sample.longestTaskMs,
    'longest frame gap, ms': sample.longestGapMs,
    'save to quiet, ms': sample.settledMs,
  };
}

function summaryOf(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return { median: sorted[sorted.length >> 1], least: sorted[0], most: sorted[sorted.length - 1] };
}

/** Figures of several saves of one kind as `{ name: { median, least, most } }`. */
export function summarizeSamples(samples) {
  const figures = samples.map(figuresOf);
  return Object.fromEntries(Object.keys(figures[0]).map((name) => [name, summaryOf(figures.map((figure) => figure[name]))]));
}

function shown({ median, least, most }) {
  const text = (value) => Math.round(value).toLocaleString('en-US');
  return least === most ? text(median) : `${text(median)} (${text(least)}-${text(most)})`;
}

/**
 * The Markdown table of `results` (`{ build, files, edit, figures }`), one column per build and size,
 * one row per figure and edit. A figure is the median, with the least and the most when they differ.
 */
export function editTable(results) {
  const columns = [...new Set(results.map((result) => `${result.build}, ${result.files.toLocaleString('en-US')} files`))];
  const cellOf = new Map(results.map((result) => [`${result.edit}\0${result.build}, ${result.files.toLocaleString('en-US')} files`, result.figures]));
  const lines = [`| Edit | Per save | ${columns.join(' | ')} |`, `|---|---|${columns.map(() => '---:|').join('')}`];
  for (const edit of EDIT_KINDS) {
    const measured = results.find((result) => result.edit === edit);
    if (!measured) continue;
    for (const name of Object.keys(measured.figures)) {
      const cells = columns.map((column) => {
        const figures = cellOf.get(`${edit}\0${column}`);
        return figures ? shown(figures[name]) : '-';
      });
      lines.push(`| ${edit} | ${name} | ${cells.join(' | ')} |`);
    }
  }
  return lines.join('\n');
}

/** What one save asked of the native side, in the order it was asked, each with its start and its time. */
export function traceLines({ trace, drawnMs, settledMs }) {
  const ms = (value) => (value === undefined ? '?' : Math.round(value)).toString().padStart(6);
  return [
    '  from    took  asked',
    ...trace.map(({ command, what, from, to }) => `${ms(from)}  ${ms(to - from)}  ${command}${what ? ` (${what})` : ''}`),
    `map drawn at ${Math.round(drawnMs)} ms, quiet at ${Math.round(settledMs)} ms`,
  ].join('\n');
}
