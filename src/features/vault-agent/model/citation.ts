import type { AnswerGrounding, CitedParagraph } from './agent-turn';

/**
 * Citation enforcement before rendering: only slugs read this turn count, and a `[[name]]` inside
 * code (a ``` fence or a backtick span) is code, not a citation. The text keeps the model's
 * Markdown, which the panel renders. `unread` (nothing read) is demoted; `uncited` (read, no
 * marker) gets the read list as source chips instead. `citation.rs` holds the same rule.
 */

export interface CitationResult {
  paragraphs: CitedParagraph[];
  grounding: AnswerGrounding;
  droppedCitations: string[];
}

/** One `[[name]]` in a paragraph: its offsets and the untrimmed name between the brackets. */
export interface WikiLink {
  start: number;
  end: number;
  name: string;
}

export function extractCitations(text: string, readSlugs: readonly string[]): CitationResult {
  const allowed = new Set(readSlugs.map((slug) => slug.trim()).filter(Boolean));
  const allowedTails = new Map<string, string>();
  for (const slug of allowed) {
    const index = slug.lastIndexOf('/');
    if (index >= 0) allowedTails.set(slug.slice(index + 1), slug);
  }

  const dropped = new Set<string>();
  const paragraphs: CitedParagraph[] = [];
  let inFence = false;

  for (const block of text.split(/\n{2,}/)) {
    const scanned = wikiLinksOutsideCode(block, inFence);
    inFence = scanned.inFence;
    const trimmed = block.trim();
    if (!trimmed) continue;
    const citations: string[] = [];
    for (const link of scanned.links) {
      const raw = link.name.trim();
      const resolved = allowed.has(raw) ? raw : allowedTails.get(raw);
      if (resolved) {
        if (!citations.includes(resolved)) citations.push(resolved);
      } else {
        dropped.add(raw);
      }
    }
    paragraphs.push({ text: trimmed, citations });
  }

  const total = paragraphs.reduce((sum, paragraph) => sum + paragraph.citations.length, 0);
  return {
    paragraphs,
    grounding: total > 0 ? 'grounded' : allowed.size > 0 ? 'uncited' : 'unread',
    droppedCitations: [...dropped],
  };
}

/**
 * Every `[[name]]` (no bracket inside) outside code in one paragraph, in order. A line starting
 * with ``` opens or closes a fence, carried to the next paragraph through `inFence`; a run of n
 * backticks opens a span the next run of exactly n backticks on that line closes.
 * O(length + backtick runs² per line).
 */
export function wikiLinksOutsideCode(paragraph: string, inFence: boolean): { links: WikiLink[]; inFence: boolean } {
  const links: WikiLink[] = [];
  let fence = inFence;
  let lineStart = 0;
  for (const line of paragraph.split('\n')) {
    if (line.trimStart().startsWith('```')) fence = !fence;
    else if (!fence) {
      for (const [from, to] of segmentsOutsideSpans(line)) {
        for (const link of wikiLinksIn(line.slice(from, to))) {
          links.push({ start: lineStart + from + link.start, end: lineStart + from + link.end, name: link.name });
        }
      }
    }
    lineStart += line.length + 1;
  }
  return { links, inFence: fence };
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
