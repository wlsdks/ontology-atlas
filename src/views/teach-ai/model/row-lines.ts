/** What a row of the list shows of a pasted text: its first two sentences, past the greeting. */

const GREETING = new RegExp([
  '^(?:',
  '(?:안녕하세요|안녕하십니까|안녕하셔요|안녕|반갑습니다|수고하세요|수고하십니다)(?!\\p{L})',
  '|(?:hello|hi|hey|dear|good (?:morning|afternoon|evening))(?!\\p{L})',
  '|(?:こんにちは|こんばんは|おはようございます|お世話になっております|お世話になります|はじめまして|初めまして)',
  '|(?:你好|您好|大家好|早上好|下午好|晚上好)(?!\\p{L})',
  ')',
].join(''), 'iu');
/** Who is greeted: a word or two with a title, or a name, up to the mark that ends it. */
const GREETED = /^(?:(?:\S{1,10} )?\S{0,10}(?:님|씨|様|さん|先生|女士|老板)|there|all|everyone|team|sir|madam|\p{Lu}[\p{L}.'-]*(?: \p{Lu}[\p{L}.'-]*){0,2})(?=\s*(?:[,.!~，。！、]|\n|$))/u;
const MARKS = /^[\s,.!~^…，。！、]+/u;

/** `text` from its first words after an opening greeting; whole when it holds nothing else. */
function pastGreeting(text: string): string {
  let rest = text.trim();
  for (let said = GREETING.exec(rest); said; said = GREETING.exec(rest)) {
    const after = rest.slice(said[0].length).replace(MARKS, '');
    rest = after.replace(GREETED, '').replace(MARKS, '');
  }
  return rest || text.trim();
}

export function rowLines(text: string): readonly [string, string | null] {
  const sentences = new Intl.Segmenter(undefined, { granularity: 'sentence' });
  const said = pastGreeting(text).split(/\r\n|\r|\n/u)
    .flatMap((line) => Array.from(sentences.segment(line), ({ segment }) => segment.trim()))
    .filter(Boolean);
  return [said[0] ?? '', said[1] ?? null];
}
