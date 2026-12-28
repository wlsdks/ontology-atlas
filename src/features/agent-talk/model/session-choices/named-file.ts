import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';

/** The word behind an `@` that the caret stands in, or right after. */
export interface NamedFile {
  /** Of the `@`. */
  start: number;
  end: number;
  /** What is typed behind the `@`, without the quotes that hold a name with a space together. */
  typed: string;
}

/** An `@` within a word, as in an e-mail address, names no file. A quote that is still open ends at the caret. */
export function fileAt(text: string, caret: number): NamedFile | null {
  for (const { index: start, 0: whole, 1: name, 2: close } of text.matchAll(/(?<=^|\s)@"([^"\n]*)("?)/gu)) {
    const end = close ? start + whole.length : caret;
    if (start < caret && caret <= start + whole.length) return { start, end, typed: close ? name! : text.slice(start + 2, caret) };
  }
  const start = text.slice(0, caret).search(/(?<=^|\s)@[^\s"]*$/u);
  if (start === -1) return null;
  const word = /^@[^\s"]*/u.exec(text.slice(start))![0];
  return { start, end: start + word.length, typed: word.slice(1) };
}

const isFolder = (name: string) => name.endsWith('/');

/**
 * As the program's own picker leaves it in the message, tried with Claude Code 2.1.358 and read from Codex's source
 * at `rust-v0.180.0`: Claude Code reads the file behind an `@`, and Codex drops the `@`, which it knows only while
 * one is typed. Both hold a name with a space together by quotes. A folder keeps the `@`, so that the list goes on.
 */
function asWritten(program: TalkProgramId, name: string): string {
  const held = /\s/u.test(name) ? `"${name}"` : name;
  return program === 'codex' && !isFolder(name) ? held : `@${held}`;
}

/** `text` with `name` in the place of `file`, and where the caret goes: behind a space, or on in a folder. */
export function writeFile(program: TalkProgramId, text: string, file: NamedFile, name: string): { text: string; caret: number } {
  const [before, after] = [text.slice(0, file.start), text.slice(file.end)];
  const written = asWritten(program, name);
  const at = before.length + written.length;
  if (isFolder(name)) return { text: before + written + after, caret: written.endsWith('"') ? at - 1 : at };
  return { text: `${before}${written}${after.startsWith(' ') ? '' : ' '}${after}`, caret: at + 1 };
}
