import { globSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';

/**
 * A script and a Vitest suite that imports it, for tests of what a changed or deleted script runs.
 * Found in the text of the suites, not written down: a named suite may stop importing its script,
 * and not taken from the import graph, which is what those tests judge.
 */
export function suiteImportingAScript() {
  for (const suite of globSync('src/**/*.test.{ts,tsx}').map((path) => path.replaceAll('\\', '/')).sort()) {
    const path = readFileSync(suite, 'utf8').match(/^import [^;]* from ['"]((?:\.\.\/)+scripts\/[^'"]+\.mjs)['"]/m)?.[1];
    if (path) return { suite, script: posix.join(posix.dirname(suite), path) };
  }
  throw new Error('no suite under src imports a script, so these tests have no example');
}
