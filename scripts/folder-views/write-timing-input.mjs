/**
 * Writes a generated folder of a given size as `src-tauri/crates/folder-views` is handed one, for
 * the crate's own timing:
 *
 *   node scripts/folder-views/write-timing-input.mjs 20000 <scratch>/input.json
 *   cargo run --release -p folder-views --example list_timing -- <scratch>/input.json
 */
import { writeFileSync } from 'node:fs';

import { documentInput, graphInput, heldFolder, NOW, sourceInput, treeInput, wikiInput, withTypeScript } from './folder-input.mjs';
import { generatedNotes, generatedSources, generatedWikiFacts } from './generated-folder.mjs';

const [count, file] = [Number(process.argv[2]), process.argv[3]];
if (!Number.isInteger(count) || count < 1 || !file) {
  process.stderr.write('usage: write-timing-input.mjs <notes> <input file to write>\n');
  process.exit(2);
}

await withTypeScript(async (modules) => {
  const files = generatedNotes(2026, count);
  const held = await heldFolder(modules, files);
  const wikiFacts = generatedWikiFacts(11, files.map(([name]) => name.slice(0, -3)).filter((slug) => slug.startsWith('wiki/')));
  const input = {
    ...graphInput(held.insights),
    documents: documentInput(held),
    folders: treeInput(held.manifest),
    now: NOW,
    wiki: wikiInput(held.manifest, wikiFacts.codes),
    wikiLinks: wikiFacts.links.map(({ slug, behind, unhashed }) => [slug, behind, unhashed]),
    wikiFindings: wikiFacts.findings.map(({ code, pages }) => [code, pages]),
    sources: sourceInput(generatedSources(13, count)),
  };
  writeFileSync(file, JSON.stringify({ input }));
  process.stdout.write(`${input.documents.length} notes, ${input.concepts.length} concepts, ${input.relations.length} relations, ${input.wiki.length} wiki pages, ${input.sources.length} sources\n`);
});
