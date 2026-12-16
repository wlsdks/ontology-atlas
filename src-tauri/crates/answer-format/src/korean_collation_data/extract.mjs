// Takes the Korean value out of each table `icu4x-datagen` wrote (README.md):
//   node extract.mjs <folder the generator wrote>
import { readFileSync, writeFileSync } from 'node:fs';

const TABLES = { tailoring: 'CollationData', reordering: 'CollationReordering', metadata: 'CollationMetadata' };

for (const [table, type] of Object.entries(TABLES)) {
  const source = readFileSync(`${process.argv[2]}/collation_${table}_v1.rs.data`, 'utf8');
  // `ko` is the first of the values, which end one before the next begins or the list closes.
  const start = source.indexOf(`icu_collator :: provider :: ${type} {`);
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
  writeFileSync(new URL(`${table}.rs.data`, import.meta.url), `// @generated\n${source.slice(start, at)}\n`);
}
