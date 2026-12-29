import { readStoredText, writeStoredText } from './preference-storage/browser-storage';

const KEY = 'ontology-atlas:last-screen:v1';

interface LastScreen {
  root: string;
  /** A destination's id, as `config/destinations` names it. */
  screen: string;
}

function readLastScreen(): LastScreen | null {
  try {
    const { root, screen } = JSON.parse(readStoredText(KEY) ?? 'null') ?? {};
    return typeof root === 'string' && typeof screen === 'string' ? { root, screen } : null;
  } catch {
    return null;
  }
}

/** Read before this run writes its own; `undefined` once the start was decided. */
let leftAt: LastScreen | null | undefined = readLastScreen();

/** The screen the last run ended on, if it had this folder open. Answers once: a later way to the map stays there. */
export function takeScreenLeft(root: string): string | null {
  const left = leftAt;
  leftAt = undefined;
  return left?.root === root ? left.screen : null;
}

export function noteScreen(root: string, screen: string): void {
  writeStoredText(KEY, JSON.stringify({ root, screen } satisfies LastScreen));
}
