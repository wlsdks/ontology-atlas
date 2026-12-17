// Takes one language's value out of each table `icu4x-datagen` wrote (README.md):
//   node extract.mjs <language> <folder the generator wrote>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const TABLES = { tailoring: 'CollationData', reordering: 'CollationReordering', metadata: 'CollationMetadata' };
/** What the generator calls each language: `zh` orders as Simplified Chinese does, by pinyin. */
const VALUES = { ko: 'KO', ja: 'JA', zh: 'UND_HANS' };

const [language, generated] = process.argv.slice(2);
const folder = new URL(`${language}/`, import.meta.url);
mkdirSync(folder, { recursive: true });

for (const [table, type] of Object.entries(TABLES)) {
  const source = readFileSync(`${generated}/collation_${table}_v1.rs.data`, 'utf8');
  // A small table names each value; a large one lists them, the asked language's first.
  const name = Math.max(source.indexOf(`const COLLATION_${table.toUpperCase()}_V1_${VALUES[language]} :`), source.indexOf('const VALUES :'));
  const start = source.indexOf(`icu_collator :: provider :: ${type} {`, name);
  if (name < 0 || start < 0 || source.slice(name, start).includes(';')) throw new Error(`no ${table} for ${language}`);
  let depth = 0;
  let at = source.indexOf('{', start);
  let quoted = false;
  do {
    const character = source[at];
    if (quoted && character === '\\') at += 1;
    else if (character === '"') quoted = !quoted;
    else if (!quoted && character === '{') depth += 1;
    else if (!quoted && character === '}') depth -= 1;
    at += 1;
  } while (depth > 0);
  writeFileSync(new URL(`${table}.rs.data`, folder), `// @generated\n${source.slice(start, at)}\n`);
}
