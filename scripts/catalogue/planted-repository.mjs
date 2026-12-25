/**
 * A small repository for the tests of the catalogue's tools: one domain in the app crate, one in a
 * composition, a module, two crates and one cut from the app with no operation. The templates and the crates' family list
 * are the real ones; nothing depends on which domains or commands Atlas has today.
 */
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FAMILY = 'src-tauri/crates/source-rules/tests/family_boundary.rs';

const contract = (domain, operation, rest) => `// Generated from the Rust types; do not edit. Regenerate with
// \`ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types\`.

export interface ${domain}Operations {
${operation}}
${rest}`;

const list = (type, name) => `use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;

act_door::operations! {
    pub(crate) register for Reads;
    fetch ${name}::${type};
}
`;

const FILES = {
  'src/shared/contract/shelf-facts.ts': contract(
    'ShelfFacts',
    "  /** The books of one shelf, in their order. */\n  shelf_books: { kind: 'fetch'; input: ShelfBooksInput; output: Array<ShelfBook> | null; code: 'shelf-gone' };\n",
    '\nexport type ShelfBook = { title: string, loan: Loan | null, };\n\nexport type Loan = { dueMs: number, };\n\nexport type ShelfBooksInput = { shelfPath: string, };\n',
  ),
  'src/shared/contract/reading-room.ts': contract('ReadingRoom', "  /** The seats beside each shelf. */\n  room_seats: { kind: 'query'; input: RoomSeatsInput; output: number; code: never };\n", '\nexport type RoomSeatsInput = Record<symbol, never>;\n'),
  'src/shared/lib/atlas-client/call.ts': "import { invoke } from '@tauri-apps/api/core';\n\nimport type { ShelfFactsOperations } from '@/shared/contract/shelf-facts';\nimport type { ReadingRoomOperations } from '@/shared/contract/reading-room';\n\nexport interface Operations extends ShelfFactsOperations, ReadingRoomOperations {}\n\n// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- no act is listed yet\nexport interface Acts {}\n\n// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- each domain adds to it\nexport interface Streams {}\n",
  'src-tauri/shrinking-lists.toml': 'commands = [\n  "read_shelf_text",\n]\n\nkept_names = [\n  "read_shelf_text",\n]\n',
  'src-tauri/Cargo.toml': '[workspace]\nmembers = [\n  "crates/desk-rules",\n  "crates/desk-care",\n]\n\n[workspace.package]\nedition = "2024"\n\n[dependencies]\ndesk-rules = { path = "crates/desk-rules" }\nurl = "2"\n\n[target.\'cfg(unix)\'.dependencies.libc]\nversion = "0.2"\n',
  'src-tauri/src/lib.rs': 'mod desks;\nmod shelf_facts;\n\nfn register_operations(app: &App, catalogue: &mut CatalogueBuilder) {\n    shelf_facts::operations::register(catalogue, &shelf_facts::reads::Reads);\n}\n\nfn run() {\n    builder\n        .invoke_handler(tauri::generate_handler![\n            desks::drawers::open_drawer,\n        ]);\n}\n',
  'src-tauri/src/desks.rs': 'use std::fmt;\n\nmod drawers;\n',
  'src-tauri/src/shelf_facts/operations.rs': list('ShelfBooks', 'shelf_books'),
  'src-tauri/src/shelf_facts/operations/shelf_books.rs': 'const NAME: &str = "shelf_books";\n',
  'src-tauri/src/shelf_facts/operations/generated_types_tests.rs': 'fn the_committed_typescript_matches_the_rust_types() {}\n',
  'src-tauri/src/compositions/reading_room/operations.rs': list('RoomSeats', 'room_seats'),
  'src-tauri/src/compositions/reading_room/operations/room_seats.rs': 'const NAME: &str = "room_seats";\n',
  'src-tauri/src/compositions/reading_room/operations/generated_types_tests.rs': 'fn the_committed_typescript_matches_the_rust_types() {}\n',
  'src/features/planted-lamp/feature.ts': "export const feature: Feature<'plantedLamp'> = { id: 'plantedLamp' };\n",
  'src/features/bookmarks/contract.ts': `// Generated from the Rust types; do not edit. Regenerate with
// \`ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types\`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** The kept places. */
    kept_places: { kind: 'query'; input: KeptPlacesInput; output: Loan; code: never };
  }
}

export type KeptPlacesInput = Record<symbol, never>;

export type Loan = { page: number, };
`,
  'src-tauri/src/features.rs': 'features! {\n    bookmarks;\n}\n',
  'src-tauri/src/features/bookmarks/operations.rs': 'use super::Needs;\n\nact_door::operations! {\n    pub(crate) register for Needs;\n    query kept_places::KeptPlaces;\n}\n',
  'src-tauri/src/features/bookmarks/operations/kept_places.rs': 'const NAME: &str = "kept_places";\n',
  'src-tauri/src/compositions.rs': 'pub(crate) mod reading_room;\n',
  'src-tauri/crates/desk-rules/Cargo.toml': '[package]\nname = "desk-rules"\n\n[package.metadata.atlas]\nkind = "rule"\n',
  'src-tauri/crates/shelf-care/Cargo.toml': '[package]\nname = "shelf-care"\n\n[package.metadata.atlas]\nkind = "area"\ndomain = "machine"\n',
  'src-tauri/crates/shelf-care/src/lib.rs': '//! What is done to a shelf.\n\npub mod commands;\nmod dusting;\n\nuse std::fmt;\n',
  'src-tauri/crates/shelf-care/src/commands.rs': '//! The commands of the page.\n\npub use super::dusting::*;\n',
  'src-tauri/crates/desk-care/Cargo.toml': '[package]\nname = "desk-care"\n\n[package.metadata.atlas]\nkind = "service"\ndomain = "machine"\n\n[dependencies]\nserde = { version = "1", features = ["derive"] }\n\n[lints]\nworkspace = true\n',
  'src-tauri/crates/desk-care/src/lib.rs': '//! Who cares for a desk.\n\nmod owner;\n\npub use owner::Owner;\n',
};

export function plantedRepository() {
  const root = mkdtempSync(path.join(tmpdir(), 'atlas-catalogue-'));
  for (const folder of ['src-tauri/crates/act-door/tests/operation_templates', 'src-tauri/crates/source-rules/tests']) cpSync(path.join(ROOT, folder), path.join(root, folder), { recursive: true });
  for (const [file, text] of Object.entries(FILES)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  const family = readFileSync(path.join(root, FAMILY), 'utf8');
  writeFileSync(path.join(root, FAMILY), family.replace(/const FAMILY: .*\n/, (head) => `${head}    (\n        "desk-care",\n        &["actor-kit", "serde"],\n    ),\n`));
  /** Every file by its path, with its text, and every folder. */
  const everything = () =>
    Object.fromEntries(readdirSync(root, { recursive: true, withFileTypes: true }).map((entry) => {
      const at = path.join(entry.parentPath, entry.name);
      return [path.relative(root, at), entry.isFile() ? readFileSync(at, 'utf8') : 'a folder'];
    }));
  return { root, everything, read: (file) => readFileSync(path.join(root, file), 'utf8'), remove: () => rmSync(root, { recursive: true, force: true }) };
}
