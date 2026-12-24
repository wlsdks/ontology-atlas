// Holds the web-researcher's shell to reading commands, because it reads pages whose text may try to
// give orders. `reading-commands.mjs` names what may run; everything else, also what cannot be read
// with certainty, is refused with a sentence that says what to write instead.

import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { GH_READS, GIT_OPTIONS, GIT_VERBS, PNPM_SCRIPTS, PROGRAMS, inScratch } from './reading-commands.mjs';
import { QUOTED, QUOTED_DOLLAR, simpleCommands } from '../guards/shell-words.mjs';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
/** Names a command may give a folder or a loop's word: no name a shell or a program acts on, as `path` in zsh or `HOME` for Git. */
const VARIABLE = /^(?:[A-Za-z]|DIR|OUT|NOTES|SCRATCH|dir|out|notes|scratch|file|files|page|topic|item)$/;
const MOST_READINGS = 200;

const realPath = (file) => (existsSync(file) ? realpathSync(file) : path.resolve(file));
const inRepository = (folder) => {
  const below = path.relative(realPath(ROOT), realPath(folder));
  return below === '' || (!below.startsWith('..') && !path.isAbsolute(below));
};

/** Files that hold keys, tokens or a shell's own settings, by the start of a name anywhere in an address. */
const SECRET_NAME = /(?:^|[/=])\.(?:env|ssh|aws|gnupg|netrc|npmrc|zsh|zprofile|zlogin|bash|profile|config|docker|kube)/;
/** Why this word may not be read: it names a secret file, or a folder that holds the person's whole home. */
function secretProblem({ text }, cwd) {
  const home = homedir();
  const address = text.replace(/^~(?=\/|$)/, home);
  const below = path.relative(home, address);
  const hiddenInHome = path.isAbsolute(address) && /^\.(?!\.|claude(?:\/|$))./.test(below);
  if (SECRET_NAME.test(text) || hiddenInHome) return 'a password, key, `.env` or shell settings file is never read';
  const holdsHome = /^(?:[/~]|\.\.?(?:\/|$))/.test(text) && !path.relative(path.resolve(cwd, address), home).startsWith('..');
  return holdsHome ? "it reaches the person's whole home folder; name the folder you need" : null;
}

const LISTS_WORDS = /\{(?=[^}]*(?:,|\.\.))/;
/** From where on a shell may replace a word by others (a glob, a brace list), or -1. `~` and `=` at the start give a full address, so the word still starts as written. */
function changesAt({ live }) {
  const found = [live.search(/[*?[^]/), live.search(LISTS_WORDS), /^[~=]./.test(live) ? 1 : -1].filter((at) => at !== -1);
  return found.length === 0 ? -1 : Math.min(...found);
}
/** Whether a word could become one that starts with `-`. In this repository a pattern finds no such file name. */
const couldBeOption = (word, outside) => changesAt(word) === 0 && (outside || word.live.search(LISTS_WORDS) === 0);

/** The word with every `$name` filled in from `values`, or the reason it cannot be. */
function filled({ text, live }, values, outside) {
  const result = { text: '', live: '' };
  for (let i = 0; i < text.length; i += 1) {
    const dollar = live[i] === '$' || live[i] === QUOTED_DOLLAR;
    if (!dollar || (text[i] === '$' && i === text.length - 1)) {
      result.text += text[i];
      result.live += live[i];
      continue;
    }
    const [whole, braced, bare] = /^\$(?:\{(\w+)\}|(\w+|\?))/.exec(text.slice(i)) ?? [];
    const name = braced ?? bare;
    const value = name === '?' ? { text: '0', live: '0' } : values.get(name);
    // zsh reads `$name[1]` and `$name:h` as a part of the value.
    if (text[i] !== '$' || !value || /^[:[]/.test(text.slice(i + whole.length))) return { problem: 'it uses a variable whose value is not known here; write the value itself' };
    if (live[i] === '$' && (/\s/.test(value.text) || (outside && changesAt(value) !== -1))) return { problem: `put \`$${name}\` in double quotes` };
    result.text += value.text;
    result.live += value.live;
    i += whole.length - 1;
  }
  return result;
}

const optionMaps = new Map();
/** `-n= --json=` as a map from each option to how it takes its value. */
function optionsOf(list) {
  if (!optionMaps.has(list)) {
    optionMaps.set(list, new Map(list.split(/\s+/).filter(Boolean).map((option) => /^([^=]+)(.*)$/.exec(option).slice(1))));
  }
  return optionMaps.get(list);
}

/** Why these words of a program are more than its named options and operands, or null. */
function wordsProblem(label, words, { options, words: wholeWords = false, most = Infinity, writtenOut = false, check, checkValue }) {
  const known = optionsOf(options);
  const unnamed = (option) => `\`${label} ${option}\` is not one of its reading options`;
  const operands = [];
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    const { text } = word;
    const changes = changesAt(word);
    if (text === '--' && !wholeWords) {
      operands.push(...words.slice(i + 1));
      break;
    }
    if (text === '-' || !text.startsWith('-')) {
      operands.push(word);
      continue;
    }
    if (known.has('-#') && /^-\d+$/.test(text)) continue;
    let name = text;
    let takes;
    let attached = '';
    let nameLength = text.length;
    if (wholeWords || text.startsWith('--')) {
      [name] = text.split('=', 1);
      nameLength = name.length;
      takes = known.get(name);
      attached = text.slice(nameLength + 1);
      if (nameLength < text.length && (!takes || wholeWords)) return unnamed(text);
    } else {
      for (let at = 1; at < text.length; at += 1) {
        name = `-${text[at]}`;
        takes = known.get(name);
        if (takes === undefined) return unnamed(text);
        if (takes === '') continue;
        nameLength = at + 1;
        attached = text.slice(nameLength).replace(/^=/, '');
        break;
      }
    }
    if (takes === undefined) return unnamed(text);
    if (changes !== -1 && changes < nameLength) return `the shell would change the option \`${text}\`; write it out`;
    const values = [];
    if (takes === '=?' || nameLength < text.length) {
      if (nameLength < text.length) values.push({ text: attached, live: word.live.slice(-attached.length) });
    } else {
      for (let count = takes.length; count > 0; count -= 1) {
        i += 1;
        if (words[i]) values.push(words[i]);
      }
      const option = values.find((value) => /^-(?!\d|$)/.test(value.text));
      if (option) return `\`${option.text}\` after \`${name}\` could be an option itself; write \`${name}=${option.text}\` or leave it out`;
    }
    for (const value of values) {
      const problem = checkValue?.(name, value);
      if (problem) return problem;
    }
  }
  if (operands.length > most) return `\`${label}\` takes at most ${most} word${most === 1 ? '' : 's'} here besides its options`;
  if (writtenOut && words.some((word) => changesAt(word) !== -1)) return `\`${label}\` takes its words written out, not as a pattern`;
  for (const [index, operand] of operands.entries()) {
    const problem = check?.({ ...operand, changes: changesAt(operand) !== -1 }, index, operands);
    if (problem) return problem;
  }
  return null;
}

function gitProblem(words) {
  const at = words.findIndex(({ text }) => !text.startsWith('-'));
  if (at === -1) return '`git` needs one of its reading commands';
  const before = words.slice(0, at).find(({ text }) => !optionsOf(GIT_OPTIONS).has(text));
  if (before) return `\`git ${before.text}\` could point Git at other settings; run it in this repository without that`;
  const verb = words[at].text;
  if (!Object.hasOwn(GIT_VERBS, verb)) return `\`git ${verb}\` is not one of its reading commands (${Object.keys(GIT_VERBS).join(', ')})`;
  return wordsProblem(`git ${verb}`, words.slice(at + 1), {
    options: GIT_VERBS[verb],
    check: ({ text }) => (/^(?:\/private)?\/(?:tmp|var)\b/.test(text) || /^(?:\.\.\/)+(?:private|tmp|var)\//.test(text) ? '`git` reads only this repository; a note is read with `cat` or `rg`' : null),
    // `%G?` starts the program that checks signatures.
    checkValue: (name, { text }) => (/^--(?:format|pretty)$/.test(name) && /%[-+ ]?G/.test(text) ? '`%G` in a format starts another program' : null),
  });
}

const GITHUB_NAME = /^(?:(?:https:\/\/)?github\.com\/)?[\w.-]+\/[\w.-]+$/;
/** An address on github.com, or a number, tag or name with no room for another host before it. */
const ON_GITHUB = /^(?:(?:https:\/\/)?github\.com\/.*|[^/]*(?:\/[^/]*)?)$/;

function ghProblem(words) {
  const [first, second] = words.map(({ text }) => text);
  const read = first === 'api' ? first : `${first} ${second}`;
  if (!Object.hasOwn(GH_READS, read)) return '`gh` may only read here: `gh api <path>`, `gh search`, `gh repo view`, and `view` or `list` of an issue, pull request or release';
  return wordsProblem(`gh ${read}`, words.slice(read === 'api' ? 1 : 2), {
    options: GH_READS[read],
    most: read.startsWith('search') ? Infinity : 1,
    check: ({ text }) => {
      if (read === 'api') return text === 'graphql' || /^\/\/|:\/\//.test(text) ? '`gh api` takes the path of a reading address; a web page is read with WebFetch' : null;
      return read.startsWith('search') || ON_GITHUB.test(text) ? null : '`gh` asks github.com only; a web page is read with WebFetch';
    },
    checkValue: (name, { text }) => {
      if (/^(?:-X|--method)$/.test(name) && text.toUpperCase() !== 'GET') return '`gh api` may only GET';
      if (read === 'api' && /^(?:-H|--header)$/.test(name) && !/^(?:Accept|X-GitHub-Api-Version):/i.test(text)) return '`gh api` may send an `Accept` header only';
      if (/^(?:-R|--repo)$/.test(name) && !GITHUB_NAME.test(text)) return '`gh` takes a repository as `owner/name`';
      return null;
    },
  });
}

function pnpmProblem(words) {
  const at = words.findIndex(({ text }) => !['-s', '--silent', 'run'].includes(text));
  const script = words[at]?.text;
  return PNPM_SCRIPTS.has(script) ? null : `\`pnpm ${script ?? ''}\` is not one of its scripts (${[...PNPM_SCRIPTS].join(', ')})`;
}

/** Programs that act on settings found in the folder they run in, so they run in this repository only. */
const READS_ITS_FOLDER = { git: gitProblem, gh: ghProblem, pnpm: pnpmProblem };

/** Whether this `gh` command says which repository it means; without that, gh asks Git in the folder. */
const namesRepository = (words) => (words[0]?.text === 'api' ? !words.some(({ text }) => text.includes('{owner}') || text.includes('{repo}'))
  : words[0]?.text === 'search' || words.some(({ text }) => /^(?:-R|--repo)/.test(text)) || (words[0]?.text === 'repo' && words[2] !== undefined && !words[2].text.startsWith('-')));

/** Whether after this `cd` the shell is surely still in the repository, from any folder of it. */
const staysInside = (target) => target !== undefined && changesAt(target) === -1 && !/[$"]/.test(target.live) && !target.text.startsWith('-')
  && !target.text.split('/').includes('..') && (!path.isAbsolute(target.text) || inRepository(target.text));

function redirectProblem({ operator, text, live }) {
  if (operator === '<' || operator === '<<<') return operator === '<' && /^\/dev\/(?!null$)/.test(text) ? `it reads ${text}` : null;
  if (text === '/dev/null' || (operator === '>&' && /^\d$/.test(text))) return null;
  return inScratch(text) && changesAt({ live }) === -1 ? null : `it writes to ${text}; notes go under the session scratchpad, given by its full address`;
}

function commandProblem(words, outside) {
  const [{ text: program }, ...rest] = words;
  const pattern = rest.find((word) => couldBeOption(word, outside));
  if (pattern) return `the shell replaces \`${pattern.text}\`, and a file's name could then be read as an option; put it in quotes or start it with \`./\``;
  if (rest.length === 1 && rest[0].text === '--version' && /^(?:git|gh|node|claude)$/.test(program)) return null;
  if (Object.hasOwn(READS_ITS_FOLDER, program)) {
    if (outside && !(program === 'gh' && namesRepository(rest))) return `\`${program}\` runs only in this repository: leave out the \`cd\`, or give a folder of it by its full address${program === 'gh' ? ', or name the repository with `-R owner/name`' : ''}`;
    return READS_ITS_FOLDER[program](rest);
  }
  if (!Object.hasOwn(PROGRAMS, program)) return `\`${program}\` is not on its list; web pages are read with WebFetch`;
  const rules = PROGRAMS[program];
  if (!rules.free) return wordsProblem(program, rest, rules);
  return rest.reduce((problem, word, index) => problem ?? rules.check?.(word, index, rest) ?? null, null);
}

/** The shell keywords before a program, and the words from the program on. */
function fromProgram(words) {
  const start = words.findIndex(({ text }) => !/^(?:do|then|else|if|while|until|!|\{)$/.test(text));
  return start === -1 ? { keywords: words, own: [] } : { keywords: words.slice(0, start), own: words.slice(start) };
}

/** Every way to fill in the loop words and folder names this command uses. */
function readings(used, known) {
  return used.reduce((maps, name) => maps.flatMap((map) => known.get(name).map((value) => new Map(map).set(name, value))), [new Map()]);
}

/**
 * Why the web-researcher may not run this command, or null when every part of it only reads.
 * `cwd` is the folder the shell starts in. `programsSetFor` lists what the checkout's own Git
 * settings would start; it is asked only for a command that runs Git.
 */
export function researcherProblem(command, { cwd = ROOT, programsSetFor = programsInSettings } = {}) {
  const commands = simpleCommands(command).map((entry) => ({
    ...entry,
    ...fromProgram(entry.words.map((text, index) => ({ text, live: entry.live[index] }))),
    redirects: entry.redirects.map(({ target, ...redirect }) => ({ ...redirect, text: target })),
  }));
  const known = new Map();
  const loops = [];
  let opening = true;
  // Any `cd` counts for the whole line: which one ran before another command is not always known.
  let outside = !inRepository(cwd);
  let runsGit = false;
  for (const { own } of commands) if (own[0]?.text === 'cd' && !staysInside(own[1])) outside = true;
  for (const { keywords, own, redirects, substitutions, expandsInput, before, after } of commands) {
    if (substitutions > 0) return 'a command inside `$(...)`, backticks or `<(...)` is not judged, so it does not run; use its result in a second call';
    if (expandsInput) return "the shell still replaces parts of this here-document; put its end word in quotes: `<<'EOF'`";
    loops.push(...keywords.filter(({ text }) => /^(?:while|until)$/.test(text)).map(() => null));
    const program = own[0]?.text;

    const folder = /^([A-Za-z]+)=(.+)$/.exec(program ?? '');
    if (opening && keywords.length === 0 && own.length === 1 && folder && VARIABLE.test(folder[1]) && redirects.length === 0 && /^(?:|;|\n|&&)$/.test(before) && /^(?:|;|\n|&&)$/.test(after)) {
      const live = own[0].live.slice(folder[1].length + 1);
      if (!inScratch(folder[2]) || !/^[\w/.@+-]+$/.test(folder[2]) || /[$"]/.test(live)) return 'only a folder under the session scratchpad gets a name, at the start of the command: `D=<its full address>`';
      known.set(folder[1], [{ text: folder[2], live: QUOTED.repeat(folder[2].length) }]);
      continue;
    }
    opening = false;
    if (/^[A-Za-z_]\w*\+?=/.test(program ?? '')) return 'it sets a variable, which can change what a program does; only a scratch folder gets a name, at the start of the command: `D=<its full address>`';

    const names = [...known.keys()].filter((name) => [...own, ...redirects].some(({ text }) => text.includes(`$${name}`) || text.includes(`\${${name}}`)));
    if (names.reduce((count, name) => count * known.get(name).length, 1) > MOST_READINGS) return 'its loops have too many words to judge; split the command';
    const loopValues = [];
    for (const values of readings(names, known)) {
      const fill = (word) => ({ ...word, ...filled(word, values, outside) });
      const filledRedirects = redirects.map(fill);
      const filledWords = own.map(fill);
      const unknown = [...filledRedirects, ...filledWords].find(({ problem }) => problem);
      if (unknown) return unknown.problem;
      for (const word of [...filledWords.slice(1), ...filledRedirects]) {
        const problem = secretProblem(word, cwd);
        if (problem) return problem;
      }
      for (const redirect of filledRedirects) {
        const problem = redirectProblem(redirect);
        if (problem) return problem;
      }
      if (program === 'for') loopValues.push(...filledWords.slice(3));
      else if (own.length > 0 && !/^(?:done|fi|\}|esac)$/.test(program)) {
        const problem = commandProblem(filledWords, outside);
        if (problem) return problem;
      }
    }
    if (program === 'for') {
      if (!VARIABLE.test(own[1]?.text ?? '') || own[2]?.text !== 'in' || loopValues.length === 0) return 'a loop is written `for f in <words>; do ...; done`, with a short name such as `f`';
      if (loopValues.some((word) => word.text.startsWith('-') || couldBeOption(word, outside))) return 'a word of a loop could be read as an option; start it with `./`';
      loops.push({ name: own[1].text, hidden: known.get(own[1].text) });
      known.set(own[1].text, loopValues);
    } else if (program === 'done') {
      const loop = loops.pop();
      if (loop?.hidden) known.set(loop.name, loop.hidden);
      else if (loop) known.delete(loop.name);
    } else if (program === 'git') runsGit = true;
  }
  const set = runsGit ? programsSetFor(cwd) : [];
  return set.length > 0 ? `this checkout's own Git settings start another program (${set.join(', ')}), so Git does not run here; read the files with \`rg\` and \`cat\`` : null;
}

/** Settings a reading Git command follows by starting the program they name. */
const STARTS_A_PROGRAM = '^(core\\.(fsmonitor|sshcommand|gitproxy|alternaterefscommand)|diff\\.external|diff\\..*\\.(command|textconv)|filter\\..*\\.(clean|smudge|process)|gpg\\.(.*\\.)?program)$';

/** Those settings in the checkout's own files. The person's own settings are theirs to choose. */
export function programsInSettings(cwd) {
  const { status, stdout } = spawnSync('git', ['config', '--show-scope', '--get-regexp', STARTS_A_PROGRAM], { cwd, encoding: 'utf8' });
  if (status === 1) return [];
  if (status !== 0) return ['its settings cannot be read'];
  return stdout.split('\n').filter((line) => /^(?:local|worktree)\t/.test(line) && !/ (?:true|false)$/.test(line)).map((line) => line.split('\t')[1].split(' ')[0]);
}
