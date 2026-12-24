/**
 * The climbs `rust-climbs.mjs` cannot resolve, looked at by a person: file by file, what is read there.
 *
 * - `climbs`: the statements that climb, as `checks:changed` prints them. One that is not listed, or
 *   a listed one that is gone, voids the declaration: the crate counts the whole tree, and every run
 *   says so, until someone looks again.
 * - `reads`, when a climb reaches the repository: the files and folders opened there. Every other
 *   path the file's literals name has to be one of `notRead`, so a new path voids it too.
 * - `notRead`: also a path a climbing literal only seems to name (`"../{name}/x"`, a refused spelling).
 * - `root`: the function that gives the repository's root; its calls in the crate are climbs.
 * - `holds`: text the reason depends on.
 *
 * No declared source asks the repository's own Git for its commits; one that does stays undeclared.
 * To look again, run the crate's tests in a copy of the repository that has only the declared paths.
 */
const boundary = 'src-tauri/crates/confined-files';

export const DECLARED_CLIMBS = {
  'src-tauri/crates/act-door/tests/app_files_inventory.rs': {
    why: 'holds the list of written files to the sources of every crate',
    climbs: ['Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")'],
    reads: ['src-tauri'],
  },
  'src-tauri/crates/act-door/tests/structure_rules.rs': {
    why: 'reads the shipped sources and manifests of every crate, and the lists that only shrink',
    climbs: ['Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")'],
    reads: ['src-tauri'],
  },
  [`${boundary}/src/absorbed_file.rs`]: {
    why: 'folds names and prints a relative link; it opens nothing by them',
    climbs: ['folders.pop()', 'parts.extend(from.iter().skip(shared).map(|_| "..".to_string()))'],
  },
  [`${boundary}/src/confined_root.rs`]: {
    why: 'folds the dots of a path it is given',
    climbs: [
      'Component::ParentDir => climb(&mut resolved), Component::Normal(part) if part == ".." => climb(&mut resolved), Component::Normal(part) => resolved.push(part),',
      'resolved.pop()',
    ],
  },
  [`${boundary}/src/scan_root.rs`]: {
    why: 'spellings the scan root refuses, so nothing below them is opened',
    climbs: ['for target in ["/", "/etc", "..", "../.."]'],
    notRead: ['docs'],
  },
  [`${boundary}/src/vault_root.rs`]: {
    why: 'climbs from a path in a temporary vault to its nearest folder that exists',
    climbs: [
      'Err(_) => match probe.parent()',
      'let is_one_name = !name.is_empty() && name != ".." && name != "." && !name.contains([\'/\', \'\\\\\', \'\\0\'])',
      'let outside = directory.path().parent().expect("parent").join(format!( "outside-',
      'let outside_target = directory .path() .parent() .expect("parent") .join("planted-target-that-does-not-exist.md")',
      'probe = probe.parent()?.to_path_buf()',
    ],
  },
  [`${boundary}/tests/family_boundary.rs`]: {
    why: 'holds the register in the architecture document to the route trees and the manifests; every key holds every manifest and clippy file',
    climbs: [
      'Path::new(env!("CARGO_MANIFEST_DIR")) .parent() .expect("the crates folder") .to_path_buf()',
      'crates_folder() .parent() .and_then(Path::parent) .expect("the repository root") .to_path_buf()',
      'let folder = manifest.parent()?.strip_prefix(root).ok()?',
    ],
    reads: ['docs/ARCHITECTURE.md', 'src/app'],
    notRead: ['src', 'src-tauri/crates'],
  },
  [`${boundary}/tests/path_confinement.rs`]: {
    why: 'spells paths a temporary vault refuses',
    climbs: [],
    notRead: ['src-tauri/crates'],
  },
  'src-tauri/crates/mcp-server/tests/support/mod.rs': {
    why: 'starts the server in the repository, where it asks Git for the top folder and reads only the vault it is given',
    root: 'repository_root',
    climbs: [
      'command .current_dir(repository_root()) .stdin(Stdio::piped()) .stdout(Stdio::piped()) .stderr(Stdio::piped())',
      'manifest .join("../../..") .canonicalize() .expect("the repository root exists")',
    ],
    reads: ['samples/storefront'],
  },
  'src-tauri/crates/mcp-server/tests/write_revision.rs': {
    why: 'spells a path outside a temporary vault',
    climbs: [],
    notRead: ['src-tauri/crates'],
  },
  'src-tauri/crates/open-folder/build.rs': {
    why: 'hashes the sources of crates it is built from, which its key holds (`ROW_MAKERS`)',
    climbs: ['let crates = here.join("..")'],
  },
  'src-tauri/crates/open-folder/tests/rows_cache.rs': {
    why: 'opens three vaults of the repository',
    climbs: ['Path::new(env!("CARGO_MANIFEST_DIR")) .join("../../..") .join(path) .canonicalize() .unwrap()'],
    reads: ['docs/ontology', 'samples/storefront', 'templates/starter-vault/ko'],
  },
  'src-tauri/src/app_shell/app_log.rs': {
    why: 'makes the folder of the log it writes',
    climbs: ['if let Some(parent) = path.parent()'],
  },
  'src-tauri/src/harness_source/tests/experiments.rs': {
    why: 'reads the repository\'s own experiment posts',
    climbs: ['let root = crate::verbatim::canonicalize(Path::new(env!("CARGO_MANIFEST_DIR")).join("..")).unwrap()'],
    reads: ['docs/experiments', 'tests/fixtures/experiment-records'],
    notRead: ['README.md', 'docs', 'samples'],
  },
  'src-tauri/src/library/note_vault/tests.rs': {
    why: 'walks a temporary vault, and looks above it for a Git folder',
    climbs: [
      'if !temp.ancestors().any(|folder| folder.join(".git").exists())',
      'while let Some((current, within)) = folders.pop()',
    ],
  },
  'src-tauri/src/llm/agent_turn/tests/door_scan.rs': {
    why: 'resolves a module name',
    climbs: ['resolved.pop()'],
  },
  'src-tauri/src/open_vault/search/filters_tests.rs': {
    why: 'opens two vaults of the repository',
    climbs: ['Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join(path)'],
    reads: ['docs/ontology', 'samples/storefront'],
  },
  'src-tauri/src/workarounds/count/tests.rs': {
    why: 'only its ignored timing counts the repository; the others count one they make',
    root: 'this_repository',
    climbs: [
      'Path::new(env!("CARGO_MANIFEST_DIR")) .parent() .expect("src-tauri sits in the repository") .to_path_buf()',
      'let root = this_repository()',
    ],
    reads: [],
    notRead: ['docs/ontology', 'docs/ontology/capabilities/library-workspace.md', 'src/views/library', 'src/views/library/ui/LibraryPage.tsx'],
    holds: 'only measure_this_repository --no-capture"]\nfn measure_this_repository() {',
  },
};
