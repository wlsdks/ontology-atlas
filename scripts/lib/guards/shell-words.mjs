// Splits a shell command into the simple commands it runs, so a guard judges programs and their
// words and not a line of text: a commit message that quotes `curl` is one word of `git`.

const OPERATOR = /^(?:\|\||&&|;;|\|&|&>>|&>|>>|<<<|<<-?|>\||[<>]&|<>|[|&;<>\n])/;
const REDIRECTS = new Set(['>', '>>', '&>', '&>>', '>|', '<>', '<', '<<<', '>&', '<&']);

/** In `live`: a character the shell takes as it stands, because it was quoted or escaped. */
export const QUOTED = '\0';
/** In `live`: a `$` inside double quotes, which is replaced but not split into words. */
export const QUOTED_DOLLAR = '"';

export const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);
export const ASSIGNMENT = /^[A-Za-z_]\w*\+?=/;

/** The program a word starts: `/usr/bin/git` and `npm@10` by their plain names. */
export const programName = (word) => word.split('/').at(-1).replace(/@.*$/, '').toLowerCase();

/** The words of a command from its program on, without leading assignments and shell keywords. */
export function fromProgram(words) {
  let at = 0;
  while (at < words.length && (ASSIGNMENT.test(words[at]) || /^(?:do|then|else|elif|if|while|until|!|\{|coproc)$/.test(words[at]))) at += 1;
  return words.slice(at);
}

/** The text of a `$(...)` or `<(...)` that opens just before `from`, and where it ends; quotes and here-documents hide a bracket. */
function enclosed(text, from) {
  let depth = 1;
  let quote = null;
  const ends = [];
  for (let i = from; i < text.length; i += 1) {
    const char = text[i];
    const document = quote === null && /^<<-?[ \t]*(["']?)([\w.-]+)\1/.exec(text.slice(i, i + 80));
    if (document) {
      ends.push(document[2]);
      i += document[0].length - 1;
    } else if (char === '\n' && ends.length > 0 && quote === null) {
      const end = new RegExp(`^\\t*${ends.shift().replace(/[.]/g, '\\.')}$`, 'm').exec(text.slice(i + 1));
      i = end ? i + end.index + end[0].length : text.length;
    } else if (char === '\\' && quote !== "'") i += 1;
    else if (quote) quote = char === quote ? null : quote;
    else if (char === '"' || char === "'") quote = char;
    else if (char === '(') depth += 1;
    else if (char === ')' && (depth -= 1) === 0) return { inner: text.slice(from, i), end: i + 1 };
  }
  return { inner: text.slice(from), end: text.length };
}

/**
 * `[{ words, live, redirects: [{ operator, target, live }], input, expandsInput, substitutions, before, after }]`
 * in order. `input` is the text of its here-documents, and `expandsInput` says the shell still
 * replaces parts of one. `before` and `after` are the operators it stands between. Each `live` is as
 * long as its word and shows what the shell still acts on: the character itself where it stood
 * unquoted, else one of the two marks above. The commands inside `$(...)`, backticks and `<(...)`
 * follow as commands of their own; `substitutions` counts them on the command that holds them.
 * `document` reads the text as the body of a here-document the shell still expands: only the commands
 * inside its substitutions run. `shell` is the same object for commands of one shell, so a `cd` counts
 * for the next: `parent` is the shell a `(...)` stands in, `within` the command a substitution is part of.
 */
export function simpleCommands(text, { document = false, within = null } = {}) {
  const commands = [];
  const inner = [];
  let shell = { parent: null, within };
  const fresh = (before) => ({ words: [], live: [], redirects: [], input: '', expandsInput: false, substitutions: 0, before, after: '', shell });
  let command = fresh('');
  let word = null;
  let live = '';
  let quoted = false;
  let redirect = null;
  const waiting = [];
  const add = (piece, marks = piece) => {
    word = `${word ?? ''}${piece}`;
    live += marks;
  };
  const addQuoted = (piece) => {
    add(piece, QUOTED.repeat(piece.length));
    quoted = true;
  };
  const clearWord = () => {
    word = null;
    live = '';
    quoted = false;
  };
  const endWord = () => {
    if (word === null) return;
    if (redirect?.startsWith('<<') && redirect !== '<<<') {
      waiting.push({ end: word, dash: redirect === '<<-', expands: !quoted, command });
      if (!quoted) command.expandsInput = true;
    } else if (redirect) command.redirects.push({ operator: redirect, target: word, live });
    else {
      command.words.push(word);
      command.live.push(live);
    }
    clearWord();
    redirect = null;
  };
  const endCommand = (operator) => {
    endWord();
    command.after = operator;
    const empty = command.words.length === 0 && command.redirects.length === 0;
    if (!empty) commands.push(command);
    // A blank line does not change what the next command follows.
    command = fresh(empty && operator === '\n' ? command.before : operator);
  };
  const substitute = (body) => {
    command.substitutions += 1;
    inner.push(...simpleCommands(body, { within: command }));
  };
  let i = 0;
  const expansion = () => {
    if (text.startsWith('$((', i)) return false;
    if (text.startsWith('$(', i)) {
      const part = enclosed(text, i + 2);
      substitute(part.inner);
      add(`$(${part.inner})`);
      i = part.end;
      return true;
    }
    if (text[i] === '`') {
      const end = text.indexOf('`', i + 1);
      const body = text.slice(i + 1, end === -1 ? undefined : end);
      substitute(body);
      add(`\`${body}\``);
      i = end === -1 ? text.length : end + 1;
      return true;
    }
    return false;
  };
  const expandUntil = (end) => {
    while (i < text.length && text[i] !== end) {
      if (text[i] === '\\') {
        // Inside double quotes a backslash stays unless it escapes one of these.
        addQuoted(text[i + 1] === '\n' ? '' : /[$`"\\]/.test(text[i + 1] ?? '') ? text[i + 1] : text.slice(i, i + 2));
        i += 2;
      } else if (!expansion()) {
        add(text[i], text[i] === '$' ? QUOTED_DOLLAR : QUOTED);
        i += 1;
      }
    }
  };
  if (document) {
    expandUntil(null);
    return inner;
  }
  while (i < text.length) {
    const char = text[i];
    if (char === '\\') {
      if (text[i + 1] !== '\n') addQuoted(text[i + 1] ?? '');
      i += 2;
    } else if (text.startsWith("$'", i)) {
      // Here a backslash escapes, the closing quote too: `$'a\'b'` is one string. Its first
      // character is marked as a live `$`, since the shell still turns `\x2d` into another one.
      const [body] = /^(?:\\[^]|[^'\\])*/.exec(text.slice(i + 2));
      add(body, body && `$${QUOTED.repeat(body.length - 1)}`);
      quoted = true;
      i += body.length + 3;
    } else if (char === "'") {
      const end = text.indexOf("'", i + 1);
      addQuoted(text.slice(i + 1, end === -1 ? undefined : end));
      i = end === -1 ? text.length : end + 1;
    } else if (char === '"') {
      addQuoted('');
      i += 1;
      expandUntil('"');
      i += 1;
    } else if (expansion()) {
      // Read above.
    } else if ((char === '<' || char === '>') && text[i + 1] === '(') {
      const part = enclosed(text, i + 2);
      substitute(part.inner);
      add(`${char}(${part.inner})`);
      i = part.end;
    } else if (char === '#' && word === null) {
      while (i < text.length && text[i] !== '\n') i += 1;
    } else if (char === ' ' || char === '\t') {
      endWord();
      i += 1;
    } else if ((char === '(' || char === ')') && redirect === null) {
      endCommand(char);
      shell = char === '(' ? { parent: shell, within: null } : (shell.parent ?? shell);
      command.shell = shell;
      i += 1;
    } else if (OPERATOR.test(text.slice(i, i + 3))) {
      const operator = OPERATOR.exec(text.slice(i, i + 3))[0];
      // `2>file`: the digit is a file descriptor, not a word.
      if (/^\d+$/.test(word ?? '') && /^[<>]/.test(operator)) clearWord();
      i += operator.length;
      if (operator === '<<' || operator === '<<-' || REDIRECTS.has(operator)) {
        endWord();
        redirect = operator;
        continue;
      }
      endCommand(operator);
      if (operator !== '\n') continue;
      for (const { end, dash, expands, command: owner } of waiting.splice(0)) {
        const from = owner.input.length;
        while (i < text.length) {
          const stop = text.indexOf('\n', i);
          const line = text.slice(i, stop === -1 ? undefined : stop);
          i = stop === -1 ? text.length : stop + 1;
          if ((dash ? line.replace(/^\t+/, '') : line) === end) break;
          owner.input += `${line}\n`;
        }
        if (expands) inner.push(...simpleCommands(owner.input.slice(from), { document: true, within: owner }));
      }
    } else {
      add(char);
      i += 1;
    }
  }
  endCommand('');
  return [...commands, ...inner];
}
