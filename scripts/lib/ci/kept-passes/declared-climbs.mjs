/**
 * The climbs `rust-climbs.mjs` cannot resolve, looked at by a person: file by file, what is read there.
 *
 * - `climbs`: the statements that climb, as `checks:changed` prints them. One that is not listed, or
 *   a listed one that is gone, voids the declaration: the crate counts the whole tree, and every run
 *   says so, until someone looks again.
 * - `reads`, when a climb reaches the repository: the files and folders opened there, a `*` for any
 *   one name (each file that fits, a new one too). Every other
 *   path the file's literals name has to be one of `notRead`, so a new path voids it too.
 * - `notRead`: also a path a climbing literal only seems to name (`"../{name}/x"`, a refused spelling),
 *   or a folder of which only `reads` is opened; then `climbs` lists the statement that climbs to it.
 * - `root`: the function that gives the repository's root; its calls in the crate are climbs.
 * - `holds`: text the reason depends on.
 *
 * No declared source asks the repository's own Git for its commits; one that does stays undeclared.
 * To look again, run the crate's tests in a copy of the repository that has only the declared paths.
 */
const boundary = 'src-tauri/crates/confined-files';

export const DECLARED_CLIMBS = {
  'src-tauri/crates/terminal-host/src/terminals/tests.rs': {
    why: 'looks above its own program for the example Cargo built beside it, in the build folder',
    climbs: ['let above = test .ancestors() .map(|folder| folder.join("examples/stand_in_agent"))'],
  },
  'src-tauri/crates/agent-programs/tests/no_name_outside.rs': {
    why: 'looks for the ids of agent programs in the shipped source of the app crate, of `agent-setup` and of the page',
    climbs: ['let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..")'],
    reads: [
      'src',
      'src-tauri/src',
      'src-tauri/crates/agents-at-work/src',
      'src-tauri/crates/build-output-clearing/src',
      'src-tauri/crates/computer-load/src',
      'src-tauri/crates/session-reading/src',
      'src-tauri/crates/agent-setup/src',
      'src-tauri/crates/work-screen/src',
      'src-tauri/crates/worktree-cleanup/src',
      'src-tauri/crates/worktree-files/src',
    ],
    notRead: ['tests'],
  },
  [`${boundary}/src/absorbed_file.rs`]: {
    why: 'folds names, prints a relative link and refuses spellings in a temporary folder; it opens nothing by them',
    climbs: ['for name in ["../AGENTS.md", "docs/AGENTS.md", "..", ".env.md", "a.txt"]', 'folders.pop()', 'parts.extend(from.iter().skip(shared).map(|_| "..".to_string()))'],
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
      'probe = probe.parent()?.to_path_buf()',
    ],
  },
  [`${boundary}/tests/path_confinement.rs`]: {
    why: 'spells paths a temporary vault refuses',
    climbs: [],
    notRead: ['src-tauri/crates'],
  },
  'src-tauri/crates/folder-answers/src/library/tests/contradictions.rs': {
    why: 'reads the capabilities of sample vaults and one recorded vault',
    climbs: ['std::fs::read_dir(repository_root().join(folder).join("capabilities")) .unwrap() .map(|entry|'],
    reads: ['samples/storefront', 'samples/storefront.ko', 'tests/fixtures/meaning-search'],
  },
  'src-tauri/crates/folder-answers/src/library/tests/reviews.rs': {
    why: 'reads the capabilities of sample vaults and one recorded vault with its questions',
    root: 'repository_root',
    climbs: [
      'Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..")',
      'for entry in std::fs::read_dir(repository_root().join(folder).join("capabilities")).unwrap()',
      'serde_json::from_slice(&std::fs::read(repository_root().join(path)).unwrap()).unwrap()',
    ],
    reads: ['samples/storefront', 'samples/storefront.ko', 'tests/fixtures/meaning-search'],
  },
  'src-tauri/crates/hardened-git/tests/nested_repositories.rs': {
    why: 'spells a path in the settings of a temporary repository, where all its `git` runs',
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
  'src-tauri/crates/source-rules/src/lib.rs': {
    why: 'climbs from the crate to the repository, which its tests read by their own declarations',
    root: 'checkout',
    climbs: ['folder.pop()'],
  },
  'src-tauri/crates/source-rules/tests/app_files_inventory.rs': {
    why: 'holds the list of written files to the sources of every crate',
    climbs: ['source_rules::checkout().join("src-tauri")'],
    reads: ['src-tauri'],
  },
  'src-tauri/crates/source-rules/tests/one_build_of_the_app.rs': {
    why: 'reads which crates are cut from the app, by the manifest of each',
    climbs: ['let crates = source_rules::checkout().join("src-tauri/crates")'],
    reads: ['src-tauri/crates'],
  },
  'src-tauri/crates/source-rules/tests/structure_rules.rs': {
    why: 'reads the shipped sources and manifests of every crate, and the lists that only shrink',
    climbs: ['source_rules::checkout().join("src-tauri")'],
    reads: ['src-tauri'],
  },
  'src-tauri/crates/source-rules/tests/structure_rules/planted_cases.rs': {
    why: 'judges two templates of another crate; `git` is only a word in the sources it plants',
    climbs: [],
    reads: ['src-tauri/crates/act-door/tests/operation_templates'],
  },
  'src-tauri/crates/source-rules/tests/family_boundary.rs': {
    why: 'holds the register of crates and routes to the route trees and the manifests; every key holds every manifest and clippy file',
    climbs: [
      'crates_folder().join("..").join(file).exists()',
      'let root = source_rules::checkout()',
      'source_rules::checkout().join("src-tauri/crates")',
      'while let Some(at) = waiting.pop()',
      'while let Some(package) = waiting.pop()',
    ],
    reads: ['docs/.generated/crates-and-routes.md', 'src/app'],
    notRead: ['app', 'src', 'src-tauri/crates'],
  },
  'src-tauri/src/app_shell/app_log.rs': {
    why: 'makes the folder of the log it writes',
    climbs: ['if let Some(parent) = path.parent()'],
  },
  'src-tauri/src/features/generated_types_tests.rs': {
    why: 'compares each feature\'s committed TypeScript with the one its Rust gives',
    climbs: ['let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join(&file)'],
    reads: ['src/features/*/contract.ts'],
    notRead: ['src/features'],
    holds: 'format!("src/features/{folder}/contract.ts")',
  },
  'src-tauri/crates/shown-changes/src/test_support/of_a_person.rs': {
    why: 'holds the recorded Git answers to Rust; its `git` runs in a temporary folder',
    climbs: [],
    reads: ['tests/fixtures/git-screen'],
  },
  'src-tauri/crates/session-reading/src/agent_sessions/tests.rs': {
    why: 'holds the recorded answer to Rust; its `git` runs in a temporary folder, where it plants `.claude`',
    climbs: [],
    reads: ['tests/fixtures/git-screen'],
    notRead: ['.claude'],
  },
  'src-tauri/crates/work-screen/src/work_status/worktrees/tests.rs': {
    why: 'its `git` runs in a temporary folder, where it plants a worktree\'s record',
    climbs: [],
  },
  'src-tauri/crates/git-review/src/snapshot/tests.rs': {
    why: 'holds one recorded Git answer to Rust; its `git` runs in a temporary folder',
    climbs: [],
    reads: ['tests/fixtures/git-screen'],
  },
  'src-tauri/crates/git-review/src/tests/screen_answers.rs': {
    why: 'holds the recorded Git answers to Rust; its `git` runs in a temporary folder',
    climbs: [],
    reads: ['tests/fixtures/git-screen'],
  },
  'src-tauri/crates/connected-code/src/harness_source/tests/experiments.rs': {
    why: 'reads the repository\'s own experiment posts',
    climbs: ['let root = confined_files::verbatim::canonicalize( Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.."), ) .unwrap()'],
    reads: ['docs/experiments', 'tests/fixtures/experiment-records'],
    notRead: ['README.md', 'docs', 'samples'],
  },
  'src-tauri/crates/source-library/src/library/note_vault/tests.rs': {
    why: 'walks a temporary vault, looks above it for a Git folder, and lists the records set aside there',
    climbs: [
      'if !temp.ancestors().any(|folder| folder.join(".git").exists())',
      'let aside = kept.pop().expect("the damaged record was set aside")',
      'let mut kept: Vec<String> = fs::read_dir(record.parent().unwrap()) .unwrap() .flatten() .map(|entry| entry.file_name().to_string_lossy().into_owned()) .filter(|name| name.starts_with("note-vault-copies.json.damaged-")) .collect()',
      'while let Some((current, within)) = folders.pop()',
    ],
  },
  'src-tauri/crates/vault-agent/src/llm/agent_turn/tests/door_scan.rs': {
    why: 'resolves a module name',
    climbs: ['resolved.pop()'],
  },
  'src-tauri/crates/vault-screens/src/open_vault/search/filters_tests.rs': {
    why: 'opens two vaults of the repository',
    climbs: ['Path::new(env!("CARGO_MANIFEST_DIR")) .join("../../..") .join(path)'],
    reads: ['docs/ontology', 'samples/storefront'],
  },
  'src-tauri/src/transports/page/tests.rs': {
    why: 'looks in the page\'s folder for the generated contracts alone',
    // Joined in two steps: `src/features` in one literal would start the app's tests for any page file.
    climbs: ['let page = Path::new(env!("CARGO_MANIFEST_DIR")).join("../src")'],
    reads: ['src/features/*/contract.ts', 'src/shared/contract'],
    notRead: ['src'],
  },
  'src-tauri/crates/vault-search/src/index.rs': {
    why: 'climbs only from one temporary folder to the other beside it',
    climbs: ['let climbed = granted.join("..").join(other.file_name().unwrap())'],
  },
  'src-tauri/crates/granted-vault/src/taking_off.rs': {
    why: 'climbs only in temporary folders: between granted ones, and to where a record is kept',
    climbs: [
      '"path": folder.parent().unwrap()',
      'let relative = PathBuf::from("../".repeat(up)).join(vault.strip_prefix("/").unwrap())',
      'let undo = agent_undo::UndoStore::new(place.parent().unwrap(), &map)',
      'let undo = agent_undo::UndoStore::new(place.parent().unwrap(), root)',
      'let undo = agent_undo::UndoStore::new(stores.parent().unwrap(), &folder)',
      'let undo = agent_undo::UndoStore::new(stores.parent().unwrap(), &map)',
    ],
  },
  'src-tauri/crates/computer-load/src/load/tests.rs': {
    why: 'searches the Rust sources of the app and of every crate',
    climbs: [
      'let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")',
      'while let Some(path) = unread.pop()',
    ],
    reads: ['src-tauri/src', 'src-tauri/crates'],
    notRead: ['src', 'tests'],
  },
  'src-tauri/crates/vault-document/tests/recorded_unknowns.rs': {
    why: 'reads the documents of the two sample vaults',
    climbs: ['let repository = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..")'],
    reads: ['samples/storefront', 'samples/storefront.ko'],
    notRead: ['README.md'],
  },
  'src-tauri/crates/workarounds/src/count/tests.rs': {
    why: 'only its ignored timing counts the repository; the others count one they make',
    root: 'this_repository',
    climbs: [
      'Path::new(env!("CARGO_MANIFEST_DIR")) .ancestors() .nth(3) .expect("the crate sits in src-tauri/crates of the repository") .to_path_buf()',
      'let root = this_repository()',
    ],
    reads: [],
    notRead: [
      'docs', 'docs/ontology', 'docs/ontology/capabilities/library-workspace.md', 'src/views/library', 'src/views/library/lib',
      'src/views/library/ui/LibraryPage.tsx',
    ],
    holds: 'only measure_this_repository --no-capture"]\nfn measure_this_repository() {',
  },
};
