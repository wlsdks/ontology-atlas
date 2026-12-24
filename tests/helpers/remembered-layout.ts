import { createHash } from "node:crypto";

import { askLayoutProgramSync } from "../../scripts/design/look/layout-program.mjs";

const answers = new Map<string, Uint8Array>();

/**
 * `askLayoutProgramSync`, asked once per request in a test file: the same bytes get the same layout, and
 * each question starts a process. Every caller gets its own copy, so none can change another's reply.
 */
export function askLayoutOnce(request: Uint8Array): Uint8Array {
  const key = createHash("sha256").update(request).digest("base64");
  const answer = answers.get(key) ?? askLayoutProgramSync(request);
  answers.set(key, answer);
  return answer.slice();
}
