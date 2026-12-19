import { appendFileSync } from 'node:fs';

/** Writes one JSON line per finished test and per finished file to `FAIL_FIRST_RESULTS`. */
export default class FailFirstReporter {
  onTestModuleEnd(testModule) {
    const file = testModule.moduleId;
    const rows = [];
    for (const test of testModule.children.allTests()) {
      const result = test.result();
      rows.push({ file, line: test.location?.line ?? null, title: test.fullName, state: result.state, errors: (result.errors ?? []).map(plain) });
    }
    rows.push({ file, end: true, errors: testModule.errors().map(plain) });
    appendFileSync(process.env.FAIL_FIRST_RESULTS, rows.map((row) => `${JSON.stringify(row)}\n`).join(''));
  }
}

function plain(error) {
  return { name: String(error?.name ?? ''), code: String(error?.code ?? ''), message: String(error?.message ?? error).slice(0, 2000) };
}
