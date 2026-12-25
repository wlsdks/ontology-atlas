/**
 * Where an answer's `[[name]]` marks stand, so the panel can draw them as chips. Which of them count
 * as citations is the runner's decision (`src-tauri/crates/vault-agent/src/llm/agent_turn/citation.rs`).
 */

/** One `[[name]]` in a paragraph: its offsets and the untrimmed name between the brackets. */
interface WikiLink {
  start: number;
  end: number;
  name: string;
}

/** The marks that opened a code fence; the runner's rule is `answer-format/src/code_fence.rs`. */
export type OpenFence = string;

const FENCE = /^(`{3,}|~{3,})(.*)$/;

function fenceAfter(line: string, open: OpenFence | null): OpenFence | null {
  const [, marks = '', after = ''] = FENCE.exec(line.trim()) ?? [];
  if (open === null) return marks && !(marks[0] === '`' && after.includes('`')) ? marks : null;
  return marks.startsWith(open) && after === '' ? null : open;
}

/**
 * Every `[[name]]` (no bracket inside) outside code in one paragraph, in order. `openFence` carries a
 * fence to the next paragraph; a run of n backticks opens a span the next run of exactly n backticks
 * on that line closes. O(length + backtick runs² per line).
 */
export function wikiLinksOutsideCode(
  paragraph: string,
  openFence: OpenFence | null,
): { links: WikiLink[]; openFence: OpenFence | null } {
  const links: WikiLink[] = [];
  let fence = openFence;
  let lineStart = 0;
  for (const line of paragraph.split('\n')) {
    const wasOpen = fence;
    fence = fenceAfter(line, wasOpen);
    if (wasOpen === null && fence === null) {
      for (const [from, to] of segmentsOutsideSpans(line)) {
        for (const link of wikiLinksIn(line.slice(from, to))) {
          links.push({ start: lineStart + from + link.start, end: lineStart + from + link.end, name: link.name });
        }
      }
    }
    lineStart += line.length + 1;
  }
  return { links, openFence: fence };
}

function backtickRunAt(line: string, at: number): number {
  let end = at;
  while (line[end] === '`') end += 1;
  return end - at;
}

/** The `[from, to)` ranges of one line that lie outside backtick code spans. */
function segmentsOutsideSpans(line: string): Array<[number, number]> {
  const segments: Array<[number, number]> = [];
  let segmentStart = 0;
  let at = 0;
  while (at < line.length) {
    if (line[at] !== '`') {
      at += 1;
      continue;
    }
    const run = backtickRunAt(line, at);
    let close = at + run;
    let closed = -1;
    while (close < line.length) {
      if (line[close] !== '`') {
        close += 1;
        continue;
      }
      const closeRun = backtickRunAt(line, close);
      if (closeRun === run) {
        closed = close + closeRun;
        break;
      }
      close += closeRun;
    }
    if (closed < 0) {
      at += run;
      continue;
    }
    segments.push([segmentStart, at]);
    segmentStart = closed;
    at = closed;
  }
  segments.push([segmentStart, line.length]);
  return segments;
}

function wikiLinksIn(text: string): WikiLink[] {
  const found: WikiLink[] = [];
  let from = 0;
  for (;;) {
    const start = text.indexOf('[[', from);
    if (start < 0) return found;
    const innerStart = start + 2;
    let length = 0;
    while (innerStart + length < text.length && text[innerStart + length] !== '[' && text[innerStart + length] !== ']') length += 1;
    if (length > 0 && text.startsWith(']]', innerStart + length)) {
      found.push({ start, end: innerStart + length + 2, name: text.slice(innerStart, innerStart + length) });
      from = innerStart + length + 2;
    } else {
      from = start + 1;
    }
  }
}
