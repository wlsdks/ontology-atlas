import { execFileSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

import { ROUTE_TREES } from '../../../scripts/web/build-app-and-site.mjs';

/**
 * `pnpm build:app` ends by reading the route trees back and failing if the router plugin changed one.
 * The plugin compares the file on disk with the LF text it generates, so a CRLF checkout (Git for
 * Windows ships `core.autocrlf=true`) makes every build look like a stale commit. `eol=lf` "uses the
 * same line endings in the working directory as in the index" (gitattributes(5)), whatever that
 * setting says; Git itself is asked, so a later line that takes a tree out of the rule is seen too.
 */
function attributesOf(path: string): Record<string, string> {
  const answer = execFileSync('git', ['check-attr', '-z', 'text', 'eol', '--', path], { encoding: 'utf8' }).split('\0');
  return { [answer[1]]: answer[2], [answer[4]]: answer[5] };
}

describe('the committed route tree is checked out byte for byte on Windows and macOS', () => {
  it.each(ROUTE_TREES)('Git checks %s out with LF, so the router plugin finds nothing to rewrite', (tree) => {
    const { text, eol } = attributesOf(tree);
    expect(eol).toBe('lf');
    expect(['auto', 'set'], 'a tree Git treats as binary keeps whatever it was committed with').toContain(text);
  });

  it('a file taken out of the rule is told apart, so the answer above is Git\'s own', () => {
    expect(attributesOf('tests/fixtures/note-vault/probe.md').text).toBe('unset');
  });
});
