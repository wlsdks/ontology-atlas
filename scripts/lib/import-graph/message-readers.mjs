/**
 * Which message namespaces a module reads, from its text. A namespace is one file per locale
 * (`messages/<locale>/<namespace>.json`), and every file is composed into `messages/<locale>.json`,
 * which most screen tests hand to `IntlProvider` whole. Such a test shows only the words its modules
 * ask for, so a changed part concerns the modules named here and the tests that reach one.
 *
 * Whatever is not recognised reads every namespace: a namespace held in a variable, a catalogue
 * handed to a function, a catalogue loaded at run time. A new way to read one costs tests, never
 * misses one.
 */
export const ANY_NAMESPACE = '*';

/** The composed catalogue of one locale, as an import names it. */
const COMPOSED = /(?:^|\/)messages\/[a-z]{2}(?:-[A-Z]{2})?(?:\.json)?$/;
/** A module path or a template that may load one: `messages/ko.json`, `messages/${locale}.json`. */
const COMPOSED_LOAD = /(['"`])[^'"`\s]*\bmessages\/(?:[a-z]{2}|\$\{[^}`]*\})(?:-[A-Z]{2})?(?:\.json)?\1/g;
const IMPORT = /\bimport\s+(type\s+)?([\w$\s{},*]+?)\s+from\s*(['"])([^'"\n]+)\3(?:\s*with\s*\{[^}]*\})?/g;
const INTL = /^use-intl(?:\/|$)/;
/** The names of the library that read a message; each stands for a call this module looks at. */
const READER = /\b(?:useTranslations|createTranslator|useMessages)\b/g;
const READS = /^(?:useTranslations|createTranslator|useMessages)$/;
const TYPE_ARGUMENTS = /^\s*<[^()]*?>(?=\s*\()/;
const NAMESPACE_ARGUMENT = /^\s*(?:(['"])([\w-]+)(?:\.[\w.-]*)?\1|`([\w-]+)(?:`|\.))/;
const NAMESPACE_FIELD = /(?:^|[{,]\s*)namespace\s*:/g;
/** `messages={ko}` and `messages={locale === 'ko' ? ko : en}`, and nothing that calls or builds: from the attribute to the name, and from the name on. */
const PROVIDER = /<IntlProvider\b[^<]*\bmessages=\{[\w$\s.=!?:'"]*$/;
const PROVIDED = /^[\w$\s.=!?:'"]*\}/;
const MESSAGES_FIELD = /(?:^|[{,]\s*)messages\s*:\s*$/;
/** The catalogues of several locales under one name, chosen by locale: `const CATALOGUES = { en, ko: korean } as const`. */
const CATALOGUE_TABLE = /\bconst\s+([\w$]+)\s*=\s*\{([\w$\s,:]*)\}(?:\s*as\s+const)?\s*;/g;

/** The namespaces the module with this text reads: a set of names, `ANY_NAMESPACE` for all. O(length). */
export function namespacesRead(source) {
  const read = new Set();
  const catalogues = new Set();
  // Imports name what the rest of the text uses, and are no use themselves.
  let text = source.replace(IMPORT, (statement, typeOnly, clause, _quote, specifier) => {
    if (typeOnly) return ' '.repeat(statement.length);
    if (INTL.test(specifier)) {
      // Under another name, or as a whole, the library cannot be followed.
      if (/\*/.test(clause)) read.add(ANY_NAMESPACE);
      for (const [, name] of clause.matchAll(/([\w$]+)\s+as\s/g)) if (READS.test(name)) read.add(ANY_NAMESPACE);
    } else if (COMPOSED.test(specifier)) {
      const named = /\{([^}]*)\}/.exec(clause)?.[1] ?? '';
      for (const each of named.split(',').map((item) => item.trim()).filter(Boolean)) {
        const [name, alias] = each.split(/\s+as\s+/);
        if (name === 'default') catalogues.add(alias);
        else read.add(name);
      }
      const whole = clause.replace(/\{[^}]*\}/, '').replace(/\*\s*as\s+/, '').replaceAll(',', ' ').trim();
      for (const name of whole.split(/\s+/).filter(Boolean)) catalogues.add(name);
    } else return statement;
    return ' '.repeat(statement.length);
  });
  if ([...text.matchAll(COMPOSED_LOAD)].length > 0) read.add(ANY_NAMESPACE);

  const translators = [];
  for (const match of text.matchAll(READER)) {
    if (/\btypeof\s+$/.test(text.slice(0, match.index))) continue;
    const end = match.index + match[0].length;
    const open = end + (TYPE_ARGUMENTS.exec(text.slice(end, end + 200))?.[0].length ?? 0);
    const call = /^\s*\(/.exec(text.slice(open));
    if (match[0] === 'useMessages' || !call) {
      // A stand-in a test gives a mock (`useTranslations: () => ...`) reads nothing.
      if (match[0] === 'useMessages' || !/^\s*:/.test(text.slice(end))) read.add(ANY_NAMESPACE);
      continue;
    }
    const start = open + call[0].length;
    if (match[0] === 'useTranslations') {
      read.add(namespaceAt(text.slice(start, start + 200)));
      continue;
    }
    const close = closingParenthesis(text, start);
    const fields = [...text.slice(start, close).matchAll(NAMESPACE_FIELD)];
    const namespace = fields.length === 1
      ? namespaceAt(text.slice(start + fields[0].index + fields[0][0].length, close)) : ANY_NAMESPACE;
    read.add(namespace);
    if (namespace !== ANY_NAMESPACE) translators.push([start, close]);
  }

  // A table of catalogues is no use of them, and one chosen out of it is a catalogue.
  const tables = new Set();
  text = text.replace(CATALOGUE_TABLE, (statement, name, body) => {
    const held = body.split(',').map((each) => each.trim()).filter(Boolean).map((each) => each.replace(/^[\w$]+\s*:\s*/, ''));
    if (held.length === 0 || !held.every((each) => catalogues.has(each))) return statement;
    tables.add(name);
    return ' '.repeat(statement.length);
  });

  for (const name of [...catalogues, ...tables]) {
    for (const { index } of text.matchAll(new RegExp(`(?<![\\w$.])${name.replaceAll('$', '\\$')}(?![\\w$])`, 'g'))) {
      const before = text.slice(Math.max(0, index - 400), index);
      let after = text.slice(index + name.length, index + name.length + 200);
      if (/\btypeof\s+$/.test(before)) continue;
      // A word of its own in quotes, and the key of an object, are no catalogue: `{ ko: koMessages }`.
      if (/['"`]$/.test(before) && before.at(-1) === after[0]) continue;
      if (/[{,]\s*$/.test(before) && /^\s*:/.test(after)) continue;
      // Nor are the name of a JSX attribute, `messages={messages}`, and the locale of an address, `/en/topology/`.
      if (/^=\{/.test(after) || (before.endsWith('/') && after.startsWith('/'))) continue;
      if (tables.has(name)) {
        const chosen = /^(?:\.[a-z]{2}\b|\[[\w$.'"]+\])/.exec(after);
        if (!chosen) {
          read.add(ANY_NAMESPACE);
          continue;
        }
        after = after.slice(chosen[0].length);
      }
      const member = /^\s*(?:\??\.\s*([A-Za-z_$][\w$]*)|(?:\?\.)?\[\s*(['"])([\w-]+)\2\s*\])/.exec(after);
      if (member) read.add(member[1] ?? member[3]);
      else if (PROVIDER.test(before) && PROVIDED.test(after)) continue;
      else if ((MESSAGES_FIELD.test(before) || (name === 'messages' && /[{,]\s*$/.test(before) && /^\s*[,}]/.test(after))) && translators.some(([start, close]) => start <= index && index < close)) continue;
      else read.add(ANY_NAMESPACE);
    }
  }
  return read;
}

/** The namespace a literal argument names, its sections left out. */
function namespaceAt(text) {
  const [, , quoted, templated] = NAMESPACE_ARGUMENT.exec(text) ?? [];
  return quoted ?? templated ?? ANY_NAMESPACE;
}

/** Where the call whose arguments begin at `start` ends; the end of the text when nothing closes it. */
function closingParenthesis(text, start) {
  let depth = 1;
  for (let at = start; at < text.length; at += 1) {
    if (text[at] === '(') depth += 1;
    else if (text[at] === ')' && (depth -= 1) === 0) return at;
  }
  return text.length;
}
