// Finds where a shell command starts a program, for the guards in this folder: behind options,
// wrappers, `bash -c`, `eval`, a pipe or a here-document into a shell, and a substitution. It follows
// `cd` and names given a value in the same command, so a guard knows the folder and the real words.
// A program that starts another one itself (`node -e`) or types into a terminal is not seen.

import { homedir } from 'node:os';
import path from 'node:path';

import { ASSIGNMENT, QUOTED_DOLLAR, SHELLS, fromProgram, programName, simpleCommands } from './shell-words.mjs';

/** Programs that only print their words. After any other word a program may stand, so an unknown wrapper is looked through. */
const PRINTS = new Set(['echo', 'printf']);
const DEEPEST = 6;

/** The folder `target` names, seen from `folder`; null when either cannot be known. */
export const folderFrom = (folder, target) =>
  target === null || (folder === null && !path.isAbsolute(target)) ? null : path.resolve(folder ?? '/', target);

/** A word as the shell would hand it on, or null when only running it tells: a name without a value here, a substitution. */
function filled(word, live, { folder, values }) {
  let text = '';
  for (let i = 0; i < word.length; ) {
    if (live[i] === '`') return null;
    if (live[i] !== '$' && live[i] !== QUOTED_DOLLAR) {
      text += word[i];
      i += 1;
      continue;
    }
    const [whole, braced, bare] = /^\$(?:\{(\w+)\}|([A-Za-z_]\w*))/.exec(word.slice(i)) ?? [];
    const name = braced ?? bare;
    const value = name === 'PWD' ? folder : values.has(name) ? values.get(name) : process.env[name];
    if (value === undefined || value === null) return null;
    text += value;
    i += whole.length;
  }
  return live[0] === '~' ? text.replace(/^~(?=\/|$)/, homedir()) : text;
}

/** The names a command gives a value, of its words before `end`. */
function assigned(command, state, end = command.words.length) {
  return command.words.slice(0, end).flatMap((word, at) => {
    const name = ASSIGNMENT.exec(word)?.[0];
    return name ? [[name.replace(/\+?=$/, ''), filled(word.slice(name.length), command.live[at].slice(name.length), state)]] : [];
  });
}

/** What a command changes for the next one in its shell: the folder, and names with their values. */
function carryOn(command, words, state) {
  const [program, ...args] = words[0] === 'builtin' || words[0] === 'command' ? words.slice(1) : words;
  if (program === undefined || /^(?:export|declare|typeset|local|readonly)$/.test(program)) {
    for (const [name, value] of assigned(command, state)) state.values.set(name, value);
  } else if (program === 'for') state.values.set(args[0], null);
  else if (program === 'read') for (const name of args) state.values.set(name, null);
  else if (program === 'popd') state.folder = null;
  else if (program === 'cd' || program === 'pushd') {
    const at = args.findIndex((arg) => !/^-(?:[LP]+|-)$/.test(arg)) - args.length;
    // `cd -` leads to a folder named `-`, which does not exist, so it reads as unknown.
    state.folder = folderFrom(state.folder, args.length === 0 ? homedir() : filled(command.words.at(at), command.live.at(at), state));
  }
}

/** The texts a shell started with `args` runs as commands. */
function scriptsOf(args, command, feeding) {
  const flag = args.findIndex((arg) => /^-[a-z]*c[a-z]*$/i.test(arg));
  if (flag !== -1) return args.slice(flag + 1);
  const file = args.some((arg, at) => !/^[-+]/.test(arg) && !/^[-+][a-z]*o$/i.test(args[at - 1] ?? ''));
  if (file && !args.some((arg) => /^-[a-z]*s/.test(arg))) return [];
  return [
    command.input,
    ...command.redirects.filter(({ operator }) => operator === '<<<').map(({ target }) => target),
    // `echo "..." | sh`: what the command before it prints is what this one runs.
    ...(feeding ? [feeding.words.slice(1).join(' '), feeding.input] : []),
  ];
}

/**
 * Each place `text` can start one of `programs`, in order, as `{ name, args, folder, values }`: the
 * folder it runs in, or null, and the names that have a value there. Throws on a command nested too
 * deep to read.
 */
export function startsOf(text, programs, { folder = null, values = new Map() } = {}, depth = 0) {
  if (depth > DEEPEST) throw new Error('its commands are nested too deep');
  const commands = simpleCommands(text);
  const states = new Map();
  const stateAt = new Map();
  const copy = (state) => ({ folder: state.folder, values: new Map(state.values) });
  const stateOf = (shell) => {
    if (!states.has(shell)) states.set(shell, copy(shell.parent ? stateOf(shell.parent) : (stateAt.get(shell.within) ?? { folder, values })));
    return states.get(shell);
  };
  return commands.flatMap((command, index) => {
    const state = stateOf(command.shell);
    const here = copy(state);
    stateAt.set(command, here);
    const all = command.words.map((word, at) => filled(word, command.live[at], here) ?? word);
    const words = fromProgram(all);
    carryOn(command, words, state);
    if (words.length === 0 || PRINTS.has(programName(words[0]))) return [];
    return words.flatMap((word, at) => {
      const name = programName(word);
      const args = words.slice(at + 1);
      const given = { folder: here.folder, values: new Map([...here.values, ...assigned(command, here, all.length - args.length - 1)]) };
      if (programs.has(name)) return [{ name, args, ...given }];
      if (name === 'eval') return startsOf(args.join(' '), programs, given, depth + 1);
      if (!SHELLS.has(name)) return [];
      const feeding = /^\|&?$/.test(command.before) ? commands[index - 1] : null;
      return scriptsOf(args, command, feeding).flatMap((script) => startsOf(script, programs, given, depth + 1));
    });
  });
}

/** Whether `args` set the short option `letter`, alone or in a group (`-anm x`). A `valued` letter takes the rest of its group, or the next word, as its value; an `attached` one only the rest. */
export function setsShort(args, letter, { valued = '', attached = '', long = [] } = {}) {
  for (let at = 0; at < args.length; at += 1) {
    if (long.includes(args[at])) {
      at += 1;
      continue;
    }
    const letters = /^-([^-].*)$/s.exec(args[at])?.[1] ?? '';
    for (let i = 0; i < letters.length; i += 1) {
      if (letters[i] === letter) return true;
      if (valued.includes(letters[i]) && i === letters.length - 1) at += 1;
      if (valued.includes(letters[i]) || attached.includes(letters[i])) break;
    }
  }
  return false;
}

/** Whether `arg` is the long option `name`, whole or cut to `shortest` letters or more, as Git accepts it. */
export const isLong = (arg, name, shortest = name.length) => arg.length >= shortest && name.startsWith(arg);
