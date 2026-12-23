// Finds where a shell command starts a program, for the guards in this folder: behind options,
// wrappers, `bash -c`, `eval`, a pipe or a here-document into a shell, and a substitution.
// A program that starts another one itself (`node -e`) or types into a terminal is not seen.

import { SHELLS, fromProgram, programName, simpleCommands } from './shell-words.mjs';

/** Programs that only print their words. After any other word a program may stand, so an unknown wrapper is looked through. */
const PRINTS = new Set(['echo', 'printf']);
const DEEPEST = 6;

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

/** Each place `text` can start one of `programs`, as `{ name, args }`. Throws on a command nested too deep to read. */
export function startsOf(text, programs, depth = 0) {
  if (depth > DEEPEST) throw new Error('its commands are nested too deep');
  const commands = simpleCommands(text);
  return commands.flatMap((command, index) => {
    const words = fromProgram(command.words);
    if (words.length === 0 || PRINTS.has(programName(words[0]))) return [];
    return words.flatMap((word, at) => {
      const name = programName(word);
      const args = words.slice(at + 1);
      if (programs.has(name)) return [{ name, args }];
      if (name === 'eval') return startsOf(args.join(' '), programs, depth + 1);
      if (!SHELLS.has(name)) return [];
      const feeding = /^\|&?$/.test(command.before) ? commands[index - 1] : null;
      return scriptsOf(args, command, feeding).flatMap((script) => startsOf(script, programs, depth + 1));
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
