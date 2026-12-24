import { expect, it } from 'vitest';

import { patchLines } from './patch-lines';

const PATCH = `diff --git a/x.sql b/x.sql
--- a/x.sql
+++ b/x.sql
@@ -1,2 +1,2 @@
 keep
--- a comment that was removed
+++ added
@@ -9 +9,0 @@ context
-last
\\ No newline at end of file
`;

it('tells the lines of a patch without its headers, a change that looks like a header among them', () => {
  expect(patchLines(PATCH)).toEqual([
    { kind: 'same', text: 'keep' },
    { kind: 'removed', text: '-- a comment that was removed' },
    { kind: 'added', text: '++ added' },
    { kind: 'gap', text: '' },
    { kind: 'removed', text: 'last' },
  ]);
});
