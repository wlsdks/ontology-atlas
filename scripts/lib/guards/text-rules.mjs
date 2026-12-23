// What the guards refused before they read shell words, kept as a floor: these patterns also see a
// command inside one quoted word for another program (`ssh host 'cd a && git push --force origin b'`).
// Each reads one line, outside here-documents. New spellings go in the verdict files, not here.

const SPACE = '[^\\S\\n]';
const START = `(?:^|(?:&&|\\|\\||;|\\|)${SPACE}+)`;
const GIT = `${START}git(?:${SPACE}+-[Cc]${SPACE}+[^\\s;|&]+)*${SPACE}+`;
const ARGS = `(?:${SPACE}+[^;|&\\n]*)?`;
const GH = `(?:^|[^A-Za-z0-9_-])gh${SPACE}+`;
const pattern = (source) => new RegExp(source, 'm');

const GIT_RULES = [
  ['bypass', /--no-verify/],
  ['short-bypass', pattern(`${GIT}(?:commit|push)${ARGS}${SPACE}-n(?:${SPACE}|$)`)],
  ['force', pattern(`${GIT}push${ARGS}${SPACE}(?:--force|--force-with-lease|-f)(?:${SPACE}|=|$)`)],
  ['main', pattern(`${GIT}push${ARGS}(?:${SPACE}(?:main|master)(?:${SPACE}|:|$)|:(?:refs/heads/)?(?:main|master)(?:${SPACE}|$))`)],
  ['reset', pattern(`${GIT}reset${ARGS}${SPACE}--hard(?:${SPACE}|$)`)],
];
const LANDING_RULES = [
  ['merge', pattern(`${GH}pr${SPACE}+merge(?:${SPACE}|$)|${GH}api${ARGS}pulls/[0-9]+/merge(?:${SPACE}|$|[?])`)],
  ['update-branch', pattern(`${GH}pr${SPACE}+update-branch(?:${SPACE}|$)`)],
  ['create', pattern(`${GH}pr${SPACE}+create(?:${SPACE}|$)`)],
];
const DRAFT = pattern(`(?:^|${SPACE})(?:--draft|-d)(?:${SPACE}|=|$)`);
const LANDER = /^(?:pnpm(?:\s+run)?\s+pr:(?:land|queue|ci)\b|node\s+scripts\/landing\/pr-land\.mjs\b)/;

/** The command without the bodies of its here-documents, which are data. */
function withoutDocuments(command) {
  const kept = [];
  let end = null;
  for (const line of command.split('\n')) {
    if (end === null) {
      kept.push(line);
      end = /<<-?\s*['"]?([A-Za-z_]\w*)['"]?/.exec(line)?.[1] ?? null;
    } else if (line.trim() === end) end = null;
  }
  return kept.join('\n');
}

const firstOf = (rules, text) => rules.find(([, rule]) => rule.test(text))?.[0] ?? null;

export const gitTextRule = (command) => firstOf(GIT_RULES, withoutDocuments(command));

export function landingTextRule(command) {
  const text = withoutDocuments(command)
    .split(/&&|\|\||;|\||\n/)
    .map((part) => part.trim())
    .filter((part) => !LANDER.test(part))
    .join('\n');
  const rule = firstOf(LANDING_RULES, text);
  return rule === 'create' && DRAFT.test(text) ? null : rule;
}

/** The text of every `$(...)` and pair of backticks, quoted or not. */
export const spelledSubstitutions = (command) =>
  [...withoutDocuments(command).matchAll(/\$\(([^()]*(?:\([^()]*\)[^()]*)*)\)|`([^`]*)`/g)].map(([, dollar, backtick]) => dollar ?? backtick);
