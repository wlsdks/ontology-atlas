/**
 * Generated terminal output that stands in for a session's history: words, colour changes and Hangul
 * syllables in lines of varying length, until the UTF-8 size reaches the budget. Seeded, so session
 * `n` is the same text on every run. Never a real agent's output.
 */

export const SESSION_BYTES = 2 * 1024 * 1024;

const WORDS = ['build', 'test', 'vault', 'concept', 'relation', 'evidence', 'read', 'write', 'check', 'pass', 'fail', 'map', 'node', 'edge', 'index', 'cache', 'source', 'review', 'agent', 'tool'];
const COLOURS = ['\x1b[31m', '\x1b[32m', '\x1b[33m', '\x1b[34m', '\x1b[35m', '\x1b[36m', '\x1b[1m', '\x1b[2m'];
const HANGUL_FIRST = 0xac00;
const HANGUL_COUNT = 11172;

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export function syntheticSession(index: number, bytes = SESSION_BYTES): string {
  const random = seededRandom(index * 2654435761 + 1);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
  const lines: string[] = [];
  let size = 0;
  let lineNumber = 0;
  while (size < bytes) {
    lineNumber += 1;
    let line = `${String(lineNumber).padStart(6, ' ')} `;
    let lineBytes = line.length;
    const words = 4 + Math.floor(random() * 14);
    for (let word = 0; word < words; word += 1) {
      const roll = random();
      if (roll < 0.12) {
        const colour = `${pick(COLOURS)}${pick(WORDS)}\x1b[0m `;
        line += colour;
        lineBytes += colour.length;
      } else if (roll < 0.22) {
        const syllables = 1 + Math.floor(random() * 4);
        for (let s = 0; s < syllables; s += 1) line += String.fromCharCode(HANGUL_FIRST + Math.floor(random() * HANGUL_COUNT));
        line += ' ';
        lineBytes += syllables * 3 + 1;
      } else {
        const plain = `${pick(WORDS)} `;
        line += plain;
        lineBytes += plain.length;
      }
    }
    line += '\r\n';
    lineBytes += 2;
    lines.push(line);
    size += lineBytes;
  }
  return lines.join('');
}
