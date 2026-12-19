// Splits a shell command into the simple commands it runs, so a guard judges programs and their
// words and not a line of text: a commit message that quotes `curl` is one word of `git`.

const OPERATOR = /^(?:\|\||&&|;;|\|&|&>>|&>|>>|<<<|<<-?|>\||[<>]&|<>|[|&;<>\n])/;
const REDIRECTS = new Set(['>', '>>', '&>', '&>>', '>|', '<>', '<', '<<<', '>&', '<&']);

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
 * `[{ words, redirects: [{ operator, target }], input, substitutions }]` in order, where `input` is
 * the text of its here-documents. The commands inside `$(...)`, backticks and `<(...)` follow as
 * commands of their own; `substitutions` counts them on the command that holds them.
 */
export function simpleCommands(text) {
  const commands = [];
  const inner = [];
  let command = { words: [], redirects: [], input: '', substitutions: 0 };
  let word = null;
  let redirect = null;
  const waiting = [];
  const endWord = () => {
    if (word === null) return;
    if (redirect?.startsWith('<<') && redirect !== '<<<') waiting.push({ end: word, dash: redirect === '<<-', command });
    else if (redirect) command.redirects.push({ operator: redirect, target: word });
    else command.words.push(word);
    word = null;
    redirect = null;
  };
  const endCommand = () => {
    endWord();
    if (command.words.length > 0 || command.redirects.length > 0) commands.push(command);
    command = { words: [], redirects: [], input: '', substitutions: 0 };
  };
  const substitute = (body) => {
    command.substitutions += 1;
    inner.push(...simpleCommands(body));
  };
  let i = 0;
  const expansion = () => {
    if (text.startsWith('$((', i)) return false;
    if (text.startsWith('$(', i)) {
      const part = enclosed(text, i + 2);
      substitute(part.inner);
      word = `${word ?? ''}$(${part.inner})`;
      i = part.end;
      return true;
    }
    if (text[i] === '`') {
      const end = text.indexOf('`', i + 1);
      const body = text.slice(i + 1, end === -1 ? undefined : end);
      substitute(body);
      word = `${word ?? ''}\`${body}\``;
      i = end === -1 ? text.length : end + 1;
      return true;
    }
    return false;
  };
  while (i < text.length) {
    const char = text[i];
    if (char === '\\') {
      if (text[i + 1] !== '\n') word = `${word ?? ''}${text[i + 1] ?? ''}`;
      i += 2;
    } else if (char === "'" || text.startsWith("$'", i)) {
      const from = char === "'" ? i + 1 : i + 2;
      const end = text.indexOf("'", from);
      word = `${word ?? ''}${text.slice(from, end === -1 ? undefined : end)}`;
      i = end === -1 ? text.length : end + 1;
    } else if (char === '"') {
      word ??= '';
      i += 1;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\') {
          // Inside double quotes a backslash stays unless it escapes one of these.
          word += text[i + 1] === '\n' ? '' : /[$`"\\]/.test(text[i + 1] ?? '') ? text[i + 1] : text.slice(i, i + 2);
          i += 2;
        } else if (!expansion()) {
          word += text[i];
          i += 1;
        }
      }
      i += 1;
    } else if (expansion()) {
      // Read above.
    } else if ((char === '<' || char === '>') && text[i + 1] === '(') {
      const part = enclosed(text, i + 2);
      substitute(part.inner);
      word = `${word ?? ''}${char}(${part.inner})`;
      i = part.end;
    } else if (char === '#' && word === null) {
      while (i < text.length && text[i] !== '\n') i += 1;
    } else if (char === ' ' || char === '\t') {
      endWord();
      i += 1;
    } else if ((char === '(' || char === ')') && redirect === null) {
      endCommand();
      i += 1;
    } else if (OPERATOR.test(text.slice(i, i + 3))) {
      const operator = OPERATOR.exec(text.slice(i, i + 3))[0];
      // `2>file`: the digit is a file descriptor, not a word.
      if (/^\d+$/.test(word ?? '') && /^[<>]/.test(operator)) word = null;
      i += operator.length;
      if (operator === '<<' || operator === '<<-' || REDIRECTS.has(operator)) {
        endWord();
        redirect = operator;
        continue;
      }
      endCommand();
      if (operator !== '\n') continue;
      for (const { end, dash, command: owner } of waiting.splice(0)) {
        while (i < text.length) {
          const stop = text.indexOf('\n', i);
          const line = text.slice(i, stop === -1 ? undefined : stop);
          i = stop === -1 ? text.length : stop + 1;
          if ((dash ? line.replace(/^\t+/, '') : line) === end) break;
          owner.input += `${line}\n`;
        }
      }
    } else {
      word = `${word ?? ''}${char}`;
      i += 1;
    }
  }
  endCommand();
  return [...commands, ...inner];
}
