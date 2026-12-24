// Finds where a shell command starts a program, for the guards in this folder: behind options,
// wrappers, `bash -c`, `eval`, a pipe or a here-document into a shell, and a substitution. It follows
// `cd` and names given a value in the same command, so a guard knows the folders and the real words.
// A program that starts another one itself (`node -e`) or types into a terminal is not seen.

import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

import { either, follow } from './shell-flow.mjs';
import { ASSIGNMENT, QUOTED_DOLLAR, SHELLS, allowance, fromProgram, programName, simpleCommands, spend } from './shell-words.mjs';

/** Programs that only print their words. After any other word a program may stand, so an unknown wrapper is looked through. */
const PRINTS = new Set(['echo', 'printf']);
const DEEPEST = 6;
/** What one command costs beside its words, in characters read: a function or a loop can run it many times. */
const PER_COMMAND = 100;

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

/** The states a command leaves for the next one in its shell, where it succeeds and where it fails. */
function leaves(command, words, state) {
  const given = (pairs) => {
    if (pairs.length === 0) return { yes: [state], no: [state] };
    const next = { ...state, values: new Map([...state.values, ...pairs]) };
    return { yes: [next], no: [next] };
  };
  const [program, ...args] = words.slice(words.findIndex((word) => !/^(?:builtin|command|noglob|time)$/.test(word)));
  if (program === undefined || /^(?:export|declare|typeset|local|readonly)$/.test(program)) return given(assigned(command, state));
  if (program === 'for' || program === 'select') return given([[args[0], null]]);
  if (program === 'read') return given(args.map((name) => [name, null]));
  if (!/^(?:cd|chdir|pushd|popd)$/.test(program) || state.folder === undefined) return given([]);
  const at = args.findIndex((arg) => !/^-(?:[A-Za-z]+|-)$/.test(arg)) - args.length;
  // `popd`, `cd -` and `cd +1` lead to a folder only the shell knows.
  const target = args.length === 0 ? homedir() : filled(command.words.at(at), command.live.at(at), state);
  const folder = program === 'popd' || (args.length === 0 && program === 'pushd') || /^[-+]\d*$/.test(target) ? null : folderFrom(state.folder, target);
  // Nobody can name it, so it may be another folder of the same repository.
  if (folder === null) return { yes: [state, { ...state, folder }], no: [state] };
  return { yes: [{ ...state, folder }], no: statSync(folder, { throwIfNoEntry: false })?.isDirectory() ? [] : [state] };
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
    ...(feeding ? [fromProgram(feeding.words).slice(1).join(' '), feeding.input] : []),
  ];
}

/**
 * Each place `text` can start one of `programs`, in order, as `{ name, args, folder, values }`: the
 * folder it runs in, or null when nobody can name it, and the names that have a value there. A place
 * that could run in several folders is there once for each. Folders are followed only when `folder`
 * says where the command starts. Throws on a command too deep, too long or too tangled to read.
 */
export function startsOf(text, programs, { folder, values = new Map() } = {}) {
  const found = [];
  const budget = allowance();

  /** Reads `script`, which starts in one of `states`, and returns the states it leaves. */
  function read(script, states, depth) {
    if (depth > DEEPEST) throw new Error('its commands are nested too deep');
    const parts = new Map();
    for (const command of simpleCommands(script, { budget })) {
      if (!parts.has(command.part)) parts.set(command.part, []);
      parts.get(command.part).push(command);
    }
    const startedIn = new Map();
    let after = states;
    for (const [{ within }, commands] of parts) {
      const end = follow(commands, startedIn.get(within) ?? states, (command, here, place) => {
        startedIn.set(command, either(startedIn.get(command) ?? [], here));
        const outcomes = here.map((state) => startsIn(command, place, state, depth));
        return { yes: either(...outcomes.map(({ yes }) => yes)), no: either(...outcomes.map(({ no }) => no)) };
      });
      if (within === null) after = end;
    }
    return after;
  }

  /** Notes what `command` starts in `state`, and returns the states it leaves. */
  function startsIn(command, { previous, from }, state, depth) {
    const all = command.words.map((word, at) => filled(word, command.live[at], state) ?? word);
    const words = fromProgram(all.slice(from));
    spend(budget, all.reduce((length, word) => length + word.length, PER_COMMAND + state.values.size));
    let after = leaves(command, words, state);
    if (words.length === 0 || PRINTS.has(programName(words[0]))) return after;
    words.forEach((word, at) => {
      const name = programName(word);
      if (!programs.has(name) && name !== 'eval' && !SHELLS.has(name)) return;
      const args = words.slice(at + 1);
      const given = { folder: state.folder, values: new Map([...state.values, ...assigned(command, state, all.length - args.length - 1)]) };
      spend(budget, args.length + given.values.size);
      if (programs.has(name)) found.push({ name, args, ...given });
      else if (name === 'eval') {
        const left = read(args.join(' '), [given], depth + 1);
        if (at === 0) after = { yes: left, no: left };
      } else {
        const feeding = /^\|&?$/.test(command.before) ? previous : null;
        for (const script of scriptsOf(args, command, feeding)) read(script, [given], depth + 1);
      }
    });
    return after;
  }

  read(text, [{ folder, values }], 0);
  return found;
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
