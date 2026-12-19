// Judges a shell command of any agent for `.claude/hooks/block-refused-source.sh`: a program that
// fetches the web may not name a refused host. The web-researcher's shell is `researcher-shell.mjs`.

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
