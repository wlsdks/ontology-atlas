// Splits a shell command into the simple commands it runs, so a guard judges programs and their
// words and not a line of text: a commit message that quotes `curl` is one word of `git`.

const OPERATOR = /^(?:\|\||&&|;;|\|&|&>>|&>|>>|<<<|<<-?|>\||[<>]&|<>|[|&;<>\n])/;
const REDIRECTS = new Set(['>', '>>', '&>', '&>>', '>|', '<>', '<', '<<<', '>&', '<&']);

/** In `live`: a character the shell takes as it stands, because it was quoted or escaped. */
export const QUOTED = '\0';
/** In `live`: a `$` inside double quotes, which is replaced but not split into words. */
export const QUOTED_DOLLAR = '"';

export const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);
export const ASSIGNMENT = /^[A-Za-z_]\w*(?:\[[^\]]*\])?\+?=/;

/** The program a word starts: `/usr/bin/git` and `npm@10` by their plain names. */
export const programName = (word) => word.split('/').at(-1).replace(/@.*$/, '').toLowerCase();

/** The words of a command from its program on, without leading assignments and shell keywords. */
export function fromProgram(words) {
  let at = 0;
  while (at < words.length && (ASSIGNMENT.test(words[at]) || /^(?:do|then|else|elif|if|while|until|!|\{|coproc)$/.test(words[at]))) at += 1;
  return words.slice(at);
}

/** How many characters one command may give to read; a part that is read again counts again. */
const MOST = 2_000_000;
export const allowance = () => ({ left: MOST });
/** Takes `amount` from what may still be read. Without an end a guard would run out of time, and its host then runs the command. */
export function spend(budget, amount) {
  budget.left -= amount;
  if (budget.left < 0) throw new Error('it is too long to read; put it in a file');
}

/**
 * The index of the `end` that closes what opened just before `from`, or -1 when it never comes. Quotes,
 * brackets, comments and here-documents hide an end. In `plain` text a single quote is an ordinary
 * character, and where the shell `counts`, `<<` shifts a number.
 */
function closing(text, from, end, { plain = false, counts = false } = {}) {
  const documents = [];
  const holdsCommands = end === ')' && !counts;
  /** How many `case` stand open: the bracket after a pattern ends nothing. */
  let cases = 0;
  for (let i = from; i < text.length; i += 1) {
    const char = text[i];
    if (char === end && cases === 0) return i;
    if (holdsCommands && /[ce]/.test(char) && /[\s;&|({!)]/.test(text[i - 1])) {
      if (/^case\s+\S+\s+in\s/.test(text.slice(i, i + 200))) cases += 1;
      else if (cases > 0 && /^esac(?![\w-])/.test(text.slice(i, i + 5))) cases -= 1;
    }
    if (char === '\\') i += 1;
    if (char === '\\' || end === '`' || end === "'") continue;
    const bracket = text.startsWith('$(', i) ? i + 1 : char === '(' && (end === ')' || end === ']') ? i : -1;
    let at = i;
    if (char === '`') at = closing(text, i + 1, '`');
    else if (char === '"') at = closing(text, i + 1, '"', { plain: true });
    else if (char === "'" && !plain) at = text[i - 1] === '$' ? closing(text, i + 1, "'") : text.indexOf("'", i + 1);
    else if (text.startsWith('${', i)) at = closing(text, i + 2, '}', { plain });
    else if (bracket !== -1) at = counts ? closing(text, bracket + 1, ')', { counts }) : (sumEnd(text, bracket) ?? closing(text, bracket + 1, ')'));
    else if (holdsCommands && char === '#' && /[\s;&|(]/.test(text[i - 1])) {
      const stop = text.indexOf('\n', i);
      at = (stop === -1 ? text.length : stop) - 1;
    } else if (holdsCommands && char === '<') {
      const [document, , quoted, bare] = /^<<(?:<|-?[ \t]*(?:(["'])(.*?)\1|\\?([\w.-]+)))/.exec(text.slice(i, i + 80)) ?? ['<'];
      if (quoted ?? bare) documents.push(quoted ?? bare);
      at = i + document.length - 1;
    } else if (char === '\n' && documents.length > 0) {
      const last = new RegExp(`^\\t*${documents.shift().replace(/[^\w ]/g, '\\$&')}$`, 'm').exec(text.slice(i + 1));
      if (last) at = i + last.index + last[0].length;
    }
    if (at === -1) return -1;
    i = at;
  }
  return -1;
}

/** Where the arithmetic that starts at `from` with `((` ends, its last bracket; null when these are two brackets around commands. */
function sumEnd(text, from) {
  const end = text.startsWith('((', from) ? closing(text, from + 2, ')', { counts: true }) : -1;
  return end !== -1 && text[end + 1] === ')' ? end + 1 : null;
}

/**
 * `[{ words, live, redirects: [{ operator, target, live }], input, expandsInput, substitutions, before, after, between, part }]`
 * in order. `input` is the text of its here-documents, and `expandsInput` says the shell still
 * replaces parts of one. `before` and `after` are the operators it stands between, and `between` lists
 * every operator since the command before it. Each `live` is as
 * long as its word and shows what the shell still acts on: the character itself where it stood
 * unquoted, else one of the two marks above. The commands inside `$(...)`, backticks, `<(...)` and
 * arithmetic follow as commands of their own; `substitutions` counts them on the command that holds
 * them. `part` is the same object for the commands of one text, and its `within` is the command that
 * text stands in. `document` reads the text as the body of a here-document the shell still expands:
 * only the commands inside its substitutions run. What opens and never ends hides nothing: it is read
 * as commands, since either the shell stops there or this reader took it for something it is not.
 */
export function simpleCommands(text, { document = false, within = null, budget = allowance() } = {}) {
  spend(budget, text.length);
  const commands = [];
  const inner = [];
  const part = { within };
  const fresh = (before, between = []) => ({ words: [], live: [], redirects: [], input: '', expandsInput: false, substitutions: 0, before, after: '', between, part });
  let command = document && within ? within : fresh('');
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
    const between = empty ? command.between : [];
    between.push(operator);
    // A blank line does not change what the next command follows.
    command = fresh(empty && operator === '\n' ? command.before : operator, between);
  };
  let i = 0;
  const endOf = (from, end, how) => {
    const at = closing(text, from, end, how);
    spend(budget, (at === -1 ? text.length : at) - from);
    return at;
  };
  const sumFrom = (from) => {
    const end = sumEnd(text, from);
    spend(budget, end === null ? 0 : end - from);
    return end;
  };
  /** Takes the text up to `end` into the word, and reads `body` as the commands inside it. */
  const substitute = (body, end) => {
    command.substitutions += 1;
    inner.push(...simpleCommands(body, { within: command, budget }));
    add(text.slice(i, end));
    i = end;
  };
  /** A part of a word the shell replaces, read whole; false when none starts here. */
  const expansion = (plain = false) => {
    const sum = text.startsWith('$((', i) ? sumFrom(i + 1) : null;
    if (sum !== null) substitute(text.slice(i + 3, sum - 1), sum + 1);
    else if (text.startsWith('$(', i)) {
      const end = endOf(i + 2, ')');
      substitute(text.slice(i + 2, end === -1 ? undefined : end), end === -1 ? text.length : end + 1);
    } else if (text[i] === '`') {
      const end = endOf(i + 1, '`');
      substitute(text.slice(i + 1, end === -1 ? undefined : end).replace(/\\([$`\\])/g, '$1'), end === -1 ? text.length : end + 1);
    } else if (text.startsWith('$[', i)) {
      const end = endOf(i + 2, ']', { counts: true });
      if (end === -1) return false;
      substitute(text.slice(i + 2, end), end + 1);
    } else if (text.startsWith('${', i)) {
      const end = endOf(i + 2, '}', { plain });
      if (end === -1 || /^\w*$/.test(text.slice(i + 2, end))) return false;
      inner.push(...simpleCommands(text.slice(i + 2, end), { document: true, within: command, budget }));
      add(text.slice(i, end + 1));
      i = end + 1;
    } else return false;
    return true;
  };
  const expandUntil = (end) => {
    while (i < end) {
      if (text[i] === '\\') {
        // Inside double quotes a backslash stays unless it escapes one of these.
        addQuoted(text[i + 1] === '\n' ? '' : /[$`"\\]/.test(text[i + 1] ?? '') ? text[i + 1] : text.slice(i, i + 2));
        i += 2;
      } else if (!expansion(true)) {
        add(text[i], text[i] === '$' ? QUOTED_DOLLAR : QUOTED);
        i += 1;
      }
    }
  };
  if (document) {
    expandUntil(text.length);
    return inner;
  }
  let end = -1;
  while (i < text.length) {
    const char = text[i];
    if (char === '\\') {
      if (text[i + 1] !== '\n') addQuoted(text[i + 1] ?? '');
      i += 2;
    } else if (text.startsWith("$'", i) && (end = endOf(i + 2, "'")) !== -1) {
      // Here a backslash escapes, the closing quote too: `$'a\'b'` is one string. Its first
      // character is marked as a live `$`, since the shell still turns `\x2d` into another one.
      const body = text.slice(i + 2, end);
      add(body, body && `$${QUOTED.repeat(body.length - 1)}`);
      quoted = true;
      i = end + 1;
    } else if (char === "'") {
      end = text.indexOf("'", i + 1);
      addQuoted(end === -1 ? char : text.slice(i + 1, end));
      i = (end === -1 ? i : end) + 1;
    } else if (char === '"') {
      end = endOf(i + 1, '"', { plain: true });
      addQuoted(end === -1 ? char : '');
      i += 1;
      if (end === -1) continue;
      expandUntil(end);
      i = Math.max(i, end + 1);
    } else if (expansion()) {
      // Read above.
    } else if ((char === '<' || char === '>') && text[i + 1] === '(') {
      end = endOf(i + 2, ')');
      substitute(text.slice(i + 2, end === -1 ? undefined : end), end === -1 ? text.length : end + 1);
    } else if (char === '(' && word === null && redirect === null && (end = sumFrom(i) ?? -1) !== -1) {
      substitute(text.slice(i + 2, end - 1), end + 1);
    } else if (char === '[' && /^[A-Za-z_]\w*$/.test(word ?? '') && fromProgram(command.words).length === 0
      && /^\+?=/.test(text.slice((end = endOf(i + 1, ']', { counts: true })) + 1, end + 3)) && end !== -1) {
      substitute(text.slice(i + 1, end), end + 1);
    } else if (char === '#' && word === null) {
      while (i < text.length && text[i] !== '\n') i += 1;
    } else if (char === ' ' || char === '\t') {
      endWord();
      i += 1;
    } else if ((char === '(' || char === ')') && redirect === null) {
      endCommand(char);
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
      for (const { end: last, dash, expands, command: owner } of waiting.splice(0)) {
        const start = i;
        const from = owner.input.length;
        let ended = false;
        while (i < text.length && !ended) {
          const stop = text.indexOf('\n', i);
          const row = text.slice(i, stop === -1 ? undefined : stop);
          i = stop === -1 ? text.length : stop + 1;
          ended = (dash ? row.replace(/^\t+/, '') : row) === last;
          if (!ended) owner.input += `${row}\n`;
        }
        spend(budget, i - start);
        if (!ended) i = start;
        if (expands) inner.push(...simpleCommands(owner.input.slice(from), { document: true, within: owner, budget }));
      }
    } else {
      add(char);
      i += 1;
    }
  }
  endCommand('');
  return [...commands, ...inner];
}
