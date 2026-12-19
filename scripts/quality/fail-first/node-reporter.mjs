/** A `node --test` reporter: one JSON line per finished test and per finished file. */
export default async function* failFirstReporter(source) {
  const stderr = new Map();
  const row = (value) => `${JSON.stringify(value)}\n`;
  for await (const { type, data } of source) {
    if (type === 'test:stderr') stderr.set(data.file, `${stderr.get(data.file) ?? ''}${data.message}`.slice(0, 20_000));
    if (type === 'test:summary' && data.file) yield row({ file: data.file, end: true, errors: [] });
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    const error = data.details?.error;
    if (error?.exitCode !== undefined) {
      // The file's own process failed outside every test; only its stderr says why.
      yield row({ file: data.file, end: true, errors: [{ name: '', code: '', message: stderr.get(data.name) ?? 'the file ended without a message' }] });
      continue;
    }
    if (error?.failureType === 'subtestsFailed' || data.details?.type === 'suite') continue;
    const cause = error?.cause ?? error;
    const skipped = data.skip !== undefined || data.todo !== undefined;
    yield row({
      file: data.file,
      line: data.line ?? null,
      title: data.name,
      state: skipped ? 'skipped' : type === 'test:pass' ? 'passed' : 'failed',
      errors: error ? [{ name: String(cause?.name ?? ''), code: String(cause?.code ?? ''), message: String(cause?.message ?? cause).slice(0, 2000) }] : [],
    });
  }
}
