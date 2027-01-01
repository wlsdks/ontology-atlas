import { isCommentOnlyChange } from '../../lib/ci/comment-only-change.mjs';

const MESSAGES = /^messages\/[^/]+\/(.+\.json)$/;

/** Why no check of the drill can speak for a file, or null where one can. */
function unheard(file) {
  if (/^(?:docs|docs-i18n)\/|\.md$/.test(file)) return 'prose, which no check reads';
  if (file.startsWith('scripts/data/')) return 'measured data, which its own command writes again';
  if (file.startsWith('src-tauri/')) return 'Rust, which the copy does not build';
  if (file.startsWith('tests/e2e/')) return 'a browser test, which the drill does not run';
  return null;
}

/**
 * What a removal did to the files that stay. `rows` are `{ status, path }` of its diff without renames, `hunksOf` and
 * `textOf(side, path)` read it. The words of one namespace are one place in every language. Files deleted whole are the
 * feature's own.
 */
export function placesOf(rows, { hunksOf, textOf }) {
  const places = new Map();
  for (const { status, path } of rows) {
    if (status === 'D') continue;
    const name = path.replace(MESSAGES, 'messages/*/$1');
    const place = places.get(name) ?? { name, files: [], hunks: 0, isNew: status === 'A', unheard: unheard(path), isComment: true };
    place.files.push(path);
    // The same words stand in each language: one of them is counted.
    place.hunks = Math.max(place.hunks, hunksOf(path));
    place.isComment &&= status !== 'A' && isCommentOnlyChange(textOf('before', path), textOf('after', path), path);
    places.set(name, place);
  }
  return { own: rows.filter(({ status }) => status === 'D').map(({ path }) => path), places: [...places.values()] };
}

/** What a check said that it did not say of the removal itself. */
export const newFindings = (now, before) => [...now].filter((finding) => !before.has(finding));

export function summaryOf({ own, places }) {
  const count = (verdict) => places.filter((place) => place.verdict === verdict).length;
  const judged = count('named') + count('silent');
  return {
    own: own.length,
    edited: places.filter(({ isNew }) => !isNew).length,
    hunks: places.reduce((sum, { hunks }) => sum + hunks, 0),
    judged,
    silent: count('silent'),
    silentPercent: judged === 0 ? 0 : Math.round((count('silent') / judged) * 100),
    comments: count('comment'),
    notJudged: count('not judged'),
  };
}

const ORDER = ['silent', 'named', 'comment', 'not judged', 'new'];

export function reportLines({ own, places, already, without, seconds }) {
  const sum = summaryOf({ own, places });
  return [
    `${sum.edited} places edited outside the ${sum.own} files that went whole (${sum.hunks} hunks). Of ${sum.judged} put back alone, ${sum.silent} are silent (${sum.silentPercent}%). ${seconds} s`,
    ...(without.length > 0 ? [`not there, so what only they would name is silent: ${without.join(', ')}`] : []),
    ...(already.length > 0 ? [`the removal itself fails ${already.length} finding(s), which say nothing of a place: ${already.slice(0, 3).join(' | ')}`] : []),
    ...places.toSorted((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict)).map(({ verdict, name, hunks, why }) => `${verdict.padEnd(10)} ${name} (${hunks}): ${why}`),
  ];
}
