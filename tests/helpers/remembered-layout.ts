import { askLayoutProgramSync } from "../../scripts/design/look/layout-program.mjs";

const answers = new Map<string, Uint8Array>();
/** One character for each of the 256 bytes, so two requests share a text only when they are the same. */
const bytesAsText = new TextDecoder("latin1");

/**
 * `askLayoutProgramSync`, asked once per request in a test file: the same bytes get the same layout, and
 * each question starts a process. Every caller gets its own copy, so none can change another's reply.
 */
export function askLayoutOnce(request: Uint8Array): Uint8Array {
  const key = bytesAsText.decode(request);
  const answer = answers.get(key) ?? askLayoutProgramSync(request);
  answers.set(key, answer);
  return answer.slice();
}
