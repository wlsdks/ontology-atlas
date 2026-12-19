import { quotedLine } from '@/shared/lib/agent-request/data-block';

/**
 * The first turn the 「make a map from my code」 door sends. A sentence, not a call: the app never calls MCP, and analysing the repository here would be a second `analyze_repo_structure`, which `AGENTS.md` forbids.
 * Breadth before depth, in one run: the agent lists every ability from the outlines and docs (the survey's list is a floor, not the inventory) and places each; then each capability is read by symbol, and the prompt asks for the rule with the cite of the lines that hold it.
 * The agent says the outline and writes it in the same run; each write applies without a card unless the person turned on Ask before every write. Titles are the words a teammate says aloud.
 * English, in the person's voice, because it lands in the transcript as their turn.
 * The map's start step sends the same turn; it names the code folder outright, or the agent
 * hunts for it with commands outside it, and each of those stops on a permission card.
 */
const FIRST_MAP_OPENING = 'Build a first map of ';

/** Whether a turn is the one `buildFromCodePrompt` writes, so a transcript can show it as one line. */
export function isBuildFromCodePrompt(text: string): boolean {
  return text.startsWith(FIRST_MAP_OPENING);
}

export function buildFromCodePrompt(
  rootPath: string | null,
  folderName: string | null,
  /** The opened folder when it is the code folder itself; omitted, the vault is `<rootPath>/atlas`. */
  vaultPath?: string | null,
  /** The app's locale: the agent answers in its language, which an English turn would not set. */
  locale?: string,
): string {
  const codeFolder = rootPath === null ? null : quotedLine(rootPath);
  const target = codeFolder ?? (folderName ? `the folder named ${quotedLine(folderName)}` : 'this folder');
  // With the vault at `<project>/atlas` the survey target is its parent, or an agent surveys only
  // the files Atlas just seeded.
  const vaultIsTheCodeFolder = Boolean(rootPath && vaultPath && vaultPath === rootPath);
  const codeRoot = !rootPath
    ? target
    : vaultIsTheCodeFolder
      ? `${codeFolder} (the vault is this folder too: write only its Markdown, never its code)`
      : `${codeFolder} (the vault sits inside it, at ${quotedLine(`${rootPath}/atlas`)})`;
  const readInside = codeFolder ?? 'that folder';
  return [
    `${FIRST_MAP_OPENING}${codeRoot}.`,
    '',
    `Read the code and docs through this server's \`analyze_repo_structure\` and your own file read and`,
    `search tools, always with an absolute path inside ${readInside}. A read-only command on named files`,
    `inside it (\`ls\`, \`find\`, \`cat\`, \`head\`, \`git log\`) runs too; search text with your search tool, not`,
    '`grep -r`. Any other command, or a path outside it, stops the run until I allow it, and I may not be watching.',
    ...replyLanguageLines(locale),
    '',
    'I want the whole product on the map first, then how each part works. Work in this order, in one go:',
    '1. Breadth. Call `analyze_repo_structure` on the folder and skip the vault folder. When it lists',
    '   areas instead of units, the code is larger than one map: follow the order its Next line gives,',
    '   which puts every domain on the map and reads the main ability of each. Otherwise outline',
    '   the main file of every unit it lists, up to sixteen files per call. From the outlines and the docs, list',
    '   every ability this product gives a user, an operator or another system. The abilities the',
    '   survey lists are the floor under that list, not all of it: each ends up as its own capability,',
    '   named in code form (`name`) or in the title of the node that covers it, or excluded by one line',
    '   for it alone in the project\'s Uncertainty that cites its path:Lline and says why.',
    '   One capability per thing a user or operator gets, and a family of siblings (plugins, adapters,',
    '   transforms) or a group of flags as one capability with its members named.',
    '2. Depth. Read every capability by symbol (`analyze_repo_structure` sourceReads with `symbol`,',
    '   three or four per call). Each read returns the body with the code that decides it: the guard',
    '   around each call in its callers, the constructor\'s defaults and the callees that decide it, each',
    '   with a `cite`. When a read says the deciding condition is in a caller, read that caller too.',
    '   Breadth comes first: if you run short, cut depth on the abilities beyond the must-have set,',
    '   never breadth.',
    '3. Tell me the outline in a few short plain sentences: the purpose, the domains, one line per',
    '   ability with its entry file, the implementation roles the rest leans on, and what depends on',
    '   what. Say what you only outlined and what you did not open. Ask only a question whose answer',
    '   changes which nodes exist, say what you will do by default, and carry on with that default',
    '   without waiting for me.',
    '4. Write all of it: project and domains, then abilities, then roles, then relations. Each write',
    '   lists what no node places yet, which entry files were never read and which rules cite no read',
    '   lines, with the exact next call;',
    '   make those calls. Then run `validate_vault`, `connect_project_source` and',
    '   `finalize_project_meaning` with its five `answers`, and tell me what the folder holds and what',
    '   is still unopened. The',
    '   app may ask me to allow a write; that is not a reason to stop and ask me here.',
    '   Finish every step in this one turn: never end it with a question or a request for my',
    '   approval. I review the map afterwards and can undo any write.',
    '',
    'Name each node the way a teammate would say it aloud, in words from the docs, README, interface',
    'text or command help: no file path, camelCase, snake_case, file extension or class suffix in a',
    'title. A product or class name the docs use is a real name. Keep each node under 150 words: a',
    'first sentence of 25 words or fewer that defines it without an identifier, then the deciding rule',
    'in one to three sentences (the condition, order or default a newcomer would ask about, with no',
    'branch ladders or status codes) followed by the cite of the read lines that hold its condition,',
    'such as `src/billing/invoice.ts:L40-L52`, then what it includes and excludes, and what you did not',
    'check. Code you did not read is an unknown, not an exclusion, and a choice you made for me is',
    'recorded as yours.',
    '',
    'A depends on B when changing B can break A in the product as it ships: consumer to provider. A',
    'caller depends on the interface it calls, or on its default implementation when the interface has',
    'no node of its own; an implementation does not depend on its interface, and an interface never',
    'depends on an implementation; the part that wires things together depends on what it wires. For',
    'every ability, ask which other ability must have run, be configured or be present first, and link',
    'them with a why that cites the read lines. Never write both directions between one pair.',
  ].join('\n');
}

const REPLY_LANGUAGE: Readonly<Record<string, string>> = { ko: 'Korean', ja: 'Japanese', zh: 'Chinese' };

/** English needs no line: the turn itself is English. */
function replyLanguageLines(locale: string | undefined): string[] {
  const language = locale ? REPLY_LANGUAGE[locale.split('-')[0] ?? ''] : undefined;
  return language ? [`Talk to me in ${language}: every message you write to me in this conversation.`] : [];
}
