import { appendFileSync } from 'node:fs';

/** Writes one JSON line per finished test, finished file and error outside every test to `FAIL_FIRST_RESULTS`. */
export default class FailFirstReporter {
  onTestModuleEnd(testModule) {
    const file = testModule.moduleId;
    const rows = [];
    for (const test of testModule.children.allTests()) {
      const result = test.result();
      rows.push({ file, line: test.location?.line ?? null, title: test.fullName, state: result.state, errors: (result.errors ?? []).map(plain) });
    }
    // A `beforeAll` that fails leaves its tests skipped, and only its `describe` says why.
    const hooks = [...testModule.children.allSuites()].flatMap((suite) => suite.errors());
    rows.push({ file, end: true, errors: [...testModule.errors(), ...hooks].map(plain) });
    write(rows);
  }

  /** An error no test owned, such as a timer firing after the page was gone: the run is red, every test green. */
  onTestRunEnd(_testModules, unhandledErrors) {
    write(unhandledErrors.map((error) => ({ file: error.VITEST_TEST_PATH ?? '', unhandled: true, errors: [plain(error)] })));
  }
}

function write(rows) {
  appendFileSync(process.env.FAIL_FIRST_RESULTS, rows.map((row) => `${JSON.stringify(row)}\n`).join(''));
}

function plain(error) {
  return { name: String(error?.name ?? ''), code: String(error?.code ?? ''), message: String(error?.message ?? error).slice(0, 2000) };
}
