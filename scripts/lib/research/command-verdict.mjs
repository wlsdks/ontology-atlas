// Judges a shell command for `.claude/hooks/block-refused-source.sh`. For every agent: a program
// that fetches the web may not name a refused host. For the web-researcher: only the commands listed
// here run at all, because it reads pages whose text may try to give orders.

import { OVERRULE_VARIABLE, overruledPages, plain, refusedHostsIn, sourceList } from './source-verdict.mjs';
import { simpleCommands } from './shell-words.mjs';

/** Programs that open a web address given on their command line. */
const FETCHERS = new Set([
  'curl', 'wget', 'wget2', 'aria2c', 'axel', 'http', 'https', 'xh', 'xhs', 'curlie', 'lynx', 'links', 'elinks', 'w3m',
  'yt-dlp', 'yt_dlp', 'youtube-dl', 'youtube_dl', 'gallery-dl', 'monolith', 'httrack', 'trafilatura', 'newspaper3k',
  'scrapy', 'shot-scraper', 'single-file', 'playwright', 'puppeteer', 'chromium', 'chrome', 'google chrome', 'firefox', 'nc', 'ncat', 'telnet',
  'websocat', 'cmux',
]);

const INTERPRETERS = /^(?:python[\d.]*|node|deno|bun|tsx|ts-node|ruby|perl|php|osascript|swift|lua)$/;
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);
/** Programs whose own arguments start another program. */
const WRAPPERS = new Set([
  'env', 'sudo', 'doas', 'command', 'exec', 'builtin', 'nohup', 'time', 'timeout', 'gtimeout', 'nice', 'caffeinate', 'stdbuf', 'setsid',
  'xargs', 'parallel', 'find', 'watch', 'npx', 'bunx', 'pnpx', 'uvx', 'uv', 'pipx', 'mise', 'npm', 'pnpm', 'yarn', 'docker', 'ssh',
]);
/** Code that reaches the network in one of those interpreters, by its own means or by starting a fetching program. */
const CALLS_OUT = /urllib|urlopen|\b(?:import|from|require\(["'])\s*requests\b|\brequests\.(?:get|post|request|session)|httpx|aiohttp|http\.client|\bsocket\.|\bfetch\s*\(|https?\.(?:get|request)\s*\(|axios|undici|net\/http|open-uri|net::http|\blwp\b|file_get_contents|yt_dlp|playwright|puppeteer|selenium|new websocket|urlsession|xmlhttp/i;
const STARTS_A_PROGRAM = /subprocess|\bsystem\s*\(|popen|child_process|\bspawn|\bexec/i;
const NAMES_A_FETCHER = /\b(?:curl|wget|yt-dlp|youtube-dl|lynx)\b/i;
const reachesOut = (code) => CALLS_OUT.test(code) || (STARTS_A_PROGRAM.test(code) && NAMES_A_FETCHER.test(code));
const ASSIGNMENT = /^[A-Za-z_]\w*\+?=/;

const programName = (word) => word.split('/').at(-1).replace(/@.*$/, '').toLowerCase();

/** The words of a command from its program on, without leading assignments and shell keywords. */
function fromProgram(words) {
  let at = 0;
  while (at < words.length && (ASSIGNMENT.test(words[at]) || /^(?:do|then|else|elif|if|while|until|!|\{|coproc)$/.test(words[at]))) at += 1;
  return words.slice(at);
}

/** What a whole command line does that matters here: whether it fetches, the code and addresses it gives an interpreter, and every word, read through wrappers, `bash -c` and `eval`. */
function survey(text, depth = 0) {
  const commands = simpleCommands(text);
  const seen = { fetches: false, code: [], given: [], words: commands.flatMap(({ words, redirects }) => [...words, ...redirects.map(({ target }) => target)]) };
  const nested = (script) => {
    if (depth >= 5) return;
    const inner = survey(script, depth + 1);
    seen.fetches ||= inner.fetches;
    seen.code.push(...inner.code);
    seen.given.push(...inner.given);
    seen.words.push(...inner.words);
  };
  const documents = commands.map(({ input }) => input).join('\n');
  for (const { words } of commands) {
    const own = fromProgram(words);
    if (own.length === 0) continue;
    const wrapped = WRAPPERS.has(programName(own[0]));
    const starts = wrapped ? own.map((_, index) => index) : [0];
    for (const at of starts) {
      const name = programName(own[at]);
      const rest = own.slice(at + 1);
      if (FETCHERS.has(name)) seen.fetches = true;
      else if (name === 'eval') nested(rest.join(' '));
      else if (SHELLS.has(name)) {
        const flag = rest.findIndex((word) => /^-[a-z]*c[a-z]*$/i.test(word));
        if (flag !== -1) nested(rest[flag + 1] ?? '');
        else {
          nested(documents);
          // `echo "curl ..." | sh`: what the earlier commands print is what this one runs.
          for (const other of commands) if (other.words !== words) nested(other.words.slice(1).join(' '));
        }
      } else if (INTERPRETERS.test(name)) {
        seen.code.push(rest.join('\n'), documents);
        seen.given.push(...rest.filter((word) => /^(?:--?[\w-]+=)?https?:/i.test(plain(word))));
      }
    }
  }
  return seen;
}

/** Whether a command sets the owner's switch for itself or for a program it starts. */
export function setsOverrule(command, depth = 0) {
  return simpleCommands(command).some(({ words }) => {
    const program = programName(fromProgram(words)[0] ?? '');
    const carries = /^(?:env|export|declare|typeset|claude|codex)$/.test(program) || program === '';
    return words.some((word, index) => word.includes(OVERRULE_VARIABLE) && (carries || (ASSIGNMENT.test(word) && words.slice(0, index).every((before) => ASSIGNMENT.test(before)))))
      || (depth < 5 && (SHELLS.has(program) || program === 'eval') && words.slice(1).some((word) => setsOverrule(word, depth + 1)));
  });
}

/** The refused host a fetching command names, or null. Pages a person allowed do not count. */
export function refusedFetch(command, { env = process.env, list = sourceList } = {}) {
  const readable = overruledPages(env).reduce((text, page) => text.replaceAll(new RegExp(`${page.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![^\\s"'\\\\)])`, 'g'), ' '), command);
  const { fetches, code, given, words } = survey(readable);
  const reaching = code.filter(reachesOut);
  return refusedHostsIn([
    ...(fetches ? words : given),
    ...reaching,
    // Literals put together in a program: "x" + ".com".
    ...reaching.map((piece) => piece.replace(/["'`]\s*\+?\s*["'`]/g, '')),
  ].join('\n'), list)[0] ?? null;
}

const GIT_READS = new Set(['log', 'show', 'diff', 'status', 'grep', 'ls-files', 'ls-tree', 'blame', 'rev-parse', 'cat-file', 'shortlog', 'describe', 'merge-base']);
const GH_READS = /^(?:api|search (?:repos|code|issues|prs|commits)|(?:repo|release|issue|pr) (?:view|list)|pr diff)\b/;
const PNPM_READS = new Set(['research:check', 'research:overlap', 'decisions:find']);
const READS = new Set(['cd', 'pwd', 'ls', 'cat', 'head', 'tail', 'wc', 'grep', 'egrep', 'fgrep', 'rg', 'find', 'sort', 'uniq', 'cut', 'tr', 'jq', 'diff', 'comm', 'stat', 'file', 'date', 'echo', 'printf', 'basename', 'dirname', 'realpath', 'test', '[', 'true', 'mkdir', 'tee', 'sleep']);
/** Options that make a reading program write a file or start another program. */
const TURNS_INTO_WRITE = {
  find: /^-(?:exec|execdir|ok|okdir|delete|fprint|fprintf|fls|fprint0)$/,
  sort: /^(?:-[a-zA-Z]*o.*|--output.*|--compress-program.*)$/,
  rg: /^--(?:pre|hostname-bin)(?:=|$)/,
  git: /^(?:-c.*|--output.*|--ext-diff|--textconv|-O.*|--open-files-in-pager.*|--exec-path.*|--config-env.*)$/,
  date: /^(?:-s|--set.*)$/,
};
const inScratch = (file) => /^(?:\/private)?\/(?:tmp|var\/folders)\/./.test(file) && !file.split('/').includes('..');

function ghProblem(words) {
  if (!GH_READS.test(words.slice(1, 3).join(' '))) return '`gh` may only read here: `gh api <path>`, `gh search`, `gh repo view`, and `view` or `list` of an issue, pull request or release';
  if (words[1] !== 'api') return null;
  for (let i = 2; i < words.length; i += 1) {
    if (/^(?:-[fF]|--field|--raw-field|--input)/.test(words[i])) return '`gh api` with a field or input sends data; put read parameters in the path';
    const method = /^(?:-X|--method)=?(.*)$/.exec(words[i]);
    if (method && (method[1] || words[i + 1] || '').toUpperCase() !== 'GET') return '`gh api` may only GET';
  }
  return null;
}

/** Why the web-researcher may not run this command, or null when every part of it only reads. */
export function researcherProblem(command) {
  // A short name for a scratch folder (`D=/tmp/notes`) is read in place; any other variable is refused.
  const folders = new Map();
  const filled = (word) => word.replace(/\$(?:\{(\w+)\}|(\w+))/g, (whole, braced, bare) => folders.get(braced ?? bare) ?? whole);
  for (const { words: given, redirects: raw, substitutions } of simpleCommands(command)) {
    const words = given.map(filled);
    const redirects = raw.map(({ operator, target }) => ({ operator, target: filled(target) }));
    if (substitutions > 0) return 'a command inside `$(...)`, backticks or `<(...)` is not judged, so it does not run; use its result in a second call';
    for (const { operator, target } of redirects) {
      if (!operator.startsWith('>') && !operator.startsWith('&>')) continue;
      if (target === '/dev/null' || (operator === '>&' && /^\d$/.test(target)) || inScratch(target)) continue;
      return `it writes to ${target}; notes go under the session scratchpad, given by its full address`;
    }
    if (words[0] === 'for' || ['done', 'fi', '}', 'esac'].includes(words[0])) continue;
    const own = words.slice(words.findIndex((word) => !/^(?:do|then|else|if|while|until|!|\{)$/.test(word)));
    if (own.length === 0) continue;
    const [program] = own;
    const folder = own.length === 1 && /^([A-Z]|[a-z]+|DIR|OUT|NOTES|SCRATCH)=(.+)$/.exec(program);
    if (folder && inScratch(folder[2])) {
      folders.set(folder[1], folder[2]);
      continue;
    }
    if (ASSIGNMENT.test(program)) return 'it sets a variable, which can change what a program does; give the full address instead';
    if (own.length === 2 && own[1] === '--version' && /^(?:git|gh|node|pnpm|claude)$/.test(program)) continue;
    const turns = own.slice(1).find((word) => TURNS_INTO_WRITE[program]?.test(word));
    if (turns) return `\`${program} ${turns}\` writes a file or starts another program`;
    if (['mkdir', 'tee'].includes(program) && !own.slice(1).every((word) => word.startsWith('-') || inScratch(word))) return `\`${program}\` may only write under the session scratchpad, given by its full address`;
    if (program === 'gh') {
      const problem = ghProblem(own);
      if (problem) return problem;
    } else if (program === 'git') {
      const verb = own.slice(1).filter((word, index, all) => !word.startsWith('-') && all[index - 1] !== '-C')[0];
      if (!GIT_READS.has(verb)) return `\`git ${verb ?? ''}\` is not one of the reading commands`;
    } else if (program === 'pnpm') {
      const verb = own.slice(1).find((word) => !['-s', '--silent', 'run'].includes(word));
      if (!PNPM_READS.has(verb)) return `\`pnpm ${verb ?? ''}\` is not one of its scripts (${[...PNPM_READS].join(', ')})`;
    } else if (program === 'sed') {
      if (own[1] !== '-n' || own.length > 4 || !/^[\d,$]+p$/.test(own[2] ?? '')) return '`sed` may only print lines: `sed -n 10,20p <file>`';
    } else if (!READS.has(program)) return `\`${program}\` is not on its list; web pages are read with WebFetch`;
  }
  return null;
}
