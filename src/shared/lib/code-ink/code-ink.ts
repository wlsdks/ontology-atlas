/** What a run of letters is in its language, as far as one line alone tells. */
export type CodeInk = "comment" | "string" | "keyword" | "number";

export interface InkedRun {
  text: string;
  ink: CodeInk | null;
}

/** Reads one line of a file in its language. */
export type LineReader = (line: string) => InkedRun[];

interface Language {
  /** Starts a comment that runs to the end of the line. */
  comment: string | null;
  /** A block comment's marks, and what a line inside one starts with. */
  block?: { open: string; close: string; inside: string };
  quotes: string;
  keywords: string;
  /** What a line of data starts with, named before its value: drawn as a keyword is. */
  key?: string;
}

const SLASHES = { comment: "//", block: { open: "/*", close: "*/", inside: "* " } } as const;
const SCRIPT: Language = {
  ...SLASHES,
  quotes: "\"'`",
  keywords:
    "abstract as async await break case catch class const continue declare default delete do else enum export extends false finally for from function get if implements import in infer instanceof interface is keyof let new null of private protected public readonly return satisfies set static super switch this throw true try type typeof undefined var void while yield",
};
const C_LIKE: Language = {
  ...SLASHES,
  quotes: "\"'",
  keywords:
    "abstract auto bool boolean break byte case catch chan char class const constexpr continue default defer delete do double else enum explicit extends extern false final finally float for foreach fun func function go goto guard if implements import in inline int interface internal let long map namespace new nil null nullptr object operator override package private protected protocol public range return select short signed sizeof static string struct super switch template this throw throws true try type typedef typename union unsigned using val var virtual void volatile when where while",
};
const RUST: Language = {
  ...SLASHES,
  // A lone `'` starts a lifetime far more often than a letter.
  quotes: '"',
  keywords:
    "as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while",
};
const HASHED: Language = {
  comment: "#",
  quotes: "\"'",
  keywords:
    "alias and as assert async await begin break case class continue def del do done elif else elsif end ensure esac except export False false fi finally for from function global if import in is lambda local module next nil None nonlocal not null or pass raise require rescue return self set then True true try unless until when while with yield",
};
const DATA: Language = { comment: "#", quotes: "\"'", keywords: "true false null on off yes no", key: String.raw`^\s*(?:- )?["']?[\w./-]+["']?(?=\s*[:=](?:\s|$))` };
const JSON_LIKE: Language = { ...SLASHES, quotes: '"', keywords: "true false null", key: String.raw`^\s*"(?:\\.|[^\\"])*"(?=\s*:)` };
const STYLES: Language = { comment: null, block: SLASHES.block, quotes: "\"'", keywords: "" };
const QUERY: Language = {
  comment: "--",
  block: SLASHES.block,
  quotes: "'",
  keywords:
    "add all alter and as asc begin between by case commit create default delete desc distinct drop else end exists from full group having if in index inner insert into is join key left like limit not null on or order outer primary references right select set table then union unique update values view when where with",
};

const BY_ENDING = new Map<string, Language>([
  ...of("ts tsx mts cts js jsx mjs cjs vue svelte", SCRIPT),
  ...of("c h cc cpp cxx hpp m mm java kt kts swift go cs scala dart php groovy gradle proto", C_LIKE),
  ...of("rs", RUST),
  ...of("py rb sh bash zsh fish pl r ex exs", HASHED),
  ...of("yml yaml toml ini conf cfg properties env", DATA),
  ...of("json jsonc json5", JSON_LIKE),
  ...of("css scss less", STYLES),
  ...of("sql", QUERY),
]);
const BY_NAME = new Map(of("dockerfile makefile rakefile gemfile justfile", HASHED));

function of(names: string, language: Language): [string, Language][] {
  return names.split(" ").map((name) => [name, language]);
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");

/** One pass over a line: whatever comes first is taken whole, so a `//` in a string starts no comment. */
function readerOf({ comment, block, quotes, keywords, key }: Language): LineReader {
  const strings = [...quotes].map((quote) => `${quote}(?:\\\\.?|[^\\\\${quote}])*(?:${quote}|$)`).join("|");
  const comments = [
    // `#` in the middle of a word, as in `a#b`, is a letter of it.
    comment === null ? null : `${comment === "#" ? "(?<![^\\s;])" : ""}${escaped(comment)}.*`,
    block ? `${escaped(block.open)}.*?(?:${escaped(block.close)}|$)` : null,
  ].filter((each) => each !== null);
  const listed = keywords === "" ? "(?!)" : `(?<![\\w$.-])(?:${keywords.split(" ").join("|")})(?![\\w$-])`;
  const word = key ? `${key}|${listed}` : listed;
  const number = "(?<![\\w$.#-])-?(?:0[xX][\\da-fA-F_]+|\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)(?![\\w$-])";
  const pattern = new RegExp(`(?<comment>${comments.join("|")})|(?<keyword>${word})|(?<string>${strings})|(?<number>${number})`, "g");
  return (line) => {
    if (block && line.trimStart().concat(" ").startsWith(block.inside)) return [{ text: line, ink: "comment" }];
    const runs: InkedRun[] = [];
    let from = 0;
    for (const match of line.matchAll(pattern)) {
      if (match[0] === "") continue;
      if (match.index > from) runs.push({ text: line.slice(from, match.index), ink: null });
      const ink = (["comment", "string", "keyword", "number"] as const).find((each) => match.groups?.[each] !== undefined) ?? null;
      runs.push({ text: match[0], ink });
      from = match.index + match[0].length;
    }
    if (from < line.length) runs.push({ text: line.slice(from), ink: null });
    return runs;
  };
}

const readers = new Map<Language, LineReader>();

/** How the lines of the file at `path` are read; `null` for a file whose language is not known here, and for prose. */
export function lineReaderOf(path: string): LineReader | null {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  const language = BY_NAME.get(name) ?? BY_ENDING.get(name.slice(name.lastIndexOf(".") + 1));
  if (!language) return null;
  const reader = readers.get(language) ?? readerOf(language);
  readers.set(language, reader);
  return reader;
}

/** `runs` cut again where `pieces` of the same line begin, each piece with its own runs. */
export function runsOfPieces<Piece extends { text: string }>(runs: readonly InkedRun[], pieces: readonly Piece[]): { piece: Piece; runs: InkedRun[] }[] {
  let at = 0;
  let used = 0;
  return pieces.map((piece) => {
    const own: InkedRun[] = [];
    let left = piece.text.length;
    while (left > 0 && at < runs.length) {
      const run = runs[at]!;
      const text = run.text.slice(used, used + left);
      own.push({ text, ink: run.ink });
      left -= text.length;
      used += text.length;
      if (used === run.text.length) {
        at += 1;
        used = 0;
      }
    }
    return { piece, runs: own };
  });
}
