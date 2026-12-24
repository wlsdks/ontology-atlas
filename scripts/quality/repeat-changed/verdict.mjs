const firstLine = (text) => {
  const line = String(text).split('\n').map((part) => part.trim()).find(Boolean) ?? '';
  return line.length > 200 ? `${line.slice(0, 197)}...` : line;
};

/**
 * What the passes over `files` say:
 *
 * - `failures`: each test, or whole file, that failed in any pass: `failed` of `passes`, the seed of
 *   the first pass it failed in (null for the order written) and the first error. A pass that ends red with no failing test fails too, since
 *   an error after the last test reddens a run in which every test passed.
 * - `unfinished`: files whose every pass the deadline cut, with how many passes finished.
 */
export function judgePasses(files, passes) {
  const failures = new Map();
  const add = (file, title, line, pass, error) => {
    const key = `${file}\0${title}`;
    const row = failures.get(key) ?? { file, title, line, failed: new Set(), passes: passes.length, seed: pass.seed, why: firstLine(error) };
    row.failed.add(pass);
    failures.set(key, row);
  };
  const finished = new Map(files.map((file) => [file, 0]));
  for (const pass of passes) {
    const ended = new Set();
    let red = false;
    for (const row of pass.rows) {
      const isTest = !row.end && !row.unhandled;
      if (row.end) ended.add(row.file);
      if (isTest ? row.state !== 'failed' : row.errors.length === 0) continue;
      red = true;
      add(row.file, isTest ? row.title : '', isTest ? row.line : null, pass, row.errors[0]?.message ?? 'it failed without a message');
    }
    for (const file of ended) if (finished.has(file)) finished.set(file, finished.get(file) + 1);
    if (pass.timedOut) continue;
    const lastLine = pass.output.trim().split('\n').at(-1) ?? '';
    for (const file of files) if (!ended.has(file)) add(file, '', null, pass, `no test ran in it: ${lastLine}`);
    if (pass.status !== 0 && !red && ended.size === files.length) add(files.join(' '), '', null, pass, `the run ended with ${pass.status} though every test passed: ${lastLine}`);
  }
  return {
    failures: [...failures.values()].map((row) => ({ ...row, failed: row.failed.size })),
    unfinished: files.filter((file) => finished.get(file) < passes.length && passes.some((pass) => pass.timedOut)).map((file) => ({ file, finished: finished.get(file) })),
  };
}
