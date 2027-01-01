//! What a folder a person picked is: a map, code that keeps its map inside, code with no map yet, or
//! documents. Read from what the notes say of themselves and from the source files there, never from
//! a name alone: a module called `atlas` with a README is no map, and a `projects` folder in a
//! repository does not make the repository one.

use std::cell::Cell;
use std::collections::VecDeque;
use std::io::ErrorKind;
use std::path::Path;

use confined_files::{
    ConfinedPath, ListedName, VAULT_NOTE_MAX_BYTES, VaultRoot, vault_walk_skips_folder,
};
use meaning_findings::is_starter_example;
use organization_documents::DocumentType;
use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;
use vault_document::Document;
use vault_document::schema::{MAP_KINDS, ORGANIZATION_DIR};

/// Where a project keeps its map, nearest first: where Atlas makes one, then beside the documents.
pub const MAP_PLACES: [&str; 2] = ["atlas", "docs/ontology"];
/// The folders a map files its notes under.
pub const NOTE_FOLDERS: [&str; 5] = [
    "projects",
    "domains",
    "capabilities",
    "elements",
    ORGANIZATION_DIR,
];
/// What the app keeps beside a folder it has opened as a map.
pub const RECORDS_FOLDER: &str = ".ontology-atlas";
/// The vault's own README names this kind.
const README_KIND: &str = "vault-readme";
const PROJECT_KIND: &str = "project";

/// A build says the folder is code before a file of it is counted.
const BUILD_FILES: [&str; 21] = [
    "package.json",
    "Cargo.toml",
    "go.mod",
    "pyproject.toml",
    "setup.py",
    "Pipfile",
    "pom.xml",
    "build.gradle",
    "build.gradle.kts",
    "settings.gradle",
    "settings.gradle.kts",
    "build.sbt",
    "build.zig",
    "Gemfile",
    "composer.json",
    "Package.swift",
    "pubspec.yaml",
    "mix.exs",
    "CMakeLists.txt",
    "meson.build",
    "deno.json",
];
const BUILD_EXTENSIONS: [&str; 5] = ["sln", "slnx", "csproj", "fsproj", "xcodeproj"];
const SOURCE_EXTENSIONS: [&str; 51] = [
    "c", "cc", "cjs", "clj", "cpp", "cs", "cts", "cu", "dart", "erl", "ex", "exs", "f90", "fs",
    "go", "groovy", "h", "hpp", "hs", "ipynb", "java", "jl", "js", "jsx", "kt", "kts", "lua", "m",
    "mjs", "ml", "mm", "mts", "nim", "php", "pl", "ps1", "py", "r", "rb", "rs", "scala", "sh",
    "sol", "sql", "svelte", "swift", "tf", "ts", "tsx", "vue", "zig",
];
/// A list of Python packages: one more sign of code, though a folder of documents may keep one too.
const PACKAGE_LIST: &str = "requirements.txt";
/// Folders whose files are not the project's own work, besides those the vault walk skips.
const BORROWED_FOLDERS: [&str; 5] = ["vendor", "target", "venv", "Pods", "third_party"];
/// Documents of a repository say nothing of whether it is code, and neither does what a wiki was
/// written from.
const DOCUMENT_FOLDERS: [&str; 3] = ["docs", "doc", "sources"];
/// What Finder leaves in a folder it has shown.
const FINDER_FILE: &str = ".DS_Store";

/// A person waits on this answer, so each look is bounded. Notes are read nearest the top first,
/// where a map's own project and README stand.
const MAX_NOTES_READ: usize = 200;
pub(crate) const MAX_NAMES: usize = 4000;

/// How much text one look for a map may read.
struct Allowance {
    /// Of one note; a longer one is passed over.
    each: u64,
    left: Cell<u64>,
    /// Whether a note that is only in the cloud is read, which downloads it.
    downloads: bool,
    /// Whether one was passed over for that.
    has_left_some: Cell<bool>,
}

/// No map was found, and notes that would have to be downloaded were not looked at.
#[derive(Debug, PartialEq, Eq)]
pub struct InTheCloud;

impl Allowance {
    /// For the one folder the person picked and waits for, as every other reader of notes.
    const fn of_a_pick() -> Self {
        Self {
            each: VAULT_NOTE_MAX_BYTES,
            left: Cell::new(u64::MAX),
            downloads: true,
            has_left_some: Cell::new(false),
        }
    }

    /// For one of many folders that nobody pressed. A concept is far shorter than this.
    const fn beside_others() -> Self {
        Self {
            each: 256 * 1024,
            left: Cell::new(8 * 1024 * 1024),
            downloads: false,
            has_left_some: Cell::new(false),
        }
    }

    fn may_open(&self, note: &ConfinedPath) -> bool {
        let is_left = !self.downloads && note.is_only_in_the_cloud();
        self.has_left_some.update(|before| before || is_left);
        !is_left
    }

    fn takes(&self, size: u64) -> bool {
        let left = self.left.get();
        let is_allowed = size <= self.each && size <= left;
        if is_allowed {
            self.left.set(left - size);
        }
        is_allowed
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct PickedFolder {
    /// Where the map stands below the folder: empty for the folder itself, `null` when no note
    /// anywhere it is looked for says it is one.
    pub map: Option<String>,
    /// A folder that is a map under a name of its own (`docs-map`, `docs/meaning`), looked for only when
    /// `map` is `null`. It may be a sample, so a person is asked before it opens.
    pub map_elsewhere: Option<String>,
    /// Whether the map found holds a concept or an organization document, not only a README, the
    /// project's note, the starter's examples or the app's records: then no agent is asked for a first
    /// map of it.
    pub holds_concepts: bool,
    /// Holds a build file, or more source files than notes.
    pub is_code: bool,
    /// Something else stands where the map would be made, or what stands there cannot be read.
    pub atlas_taken: bool,
}

/// O(names of the folder, at most `MAX_NAMES`) and the bytes of at most `MAX_NOTES_READ` notes in
/// each place a map is looked for. A folder that cannot be listed holds nothing.
pub fn read_picked_folder(root: &VaultRoot) -> PickedFolder {
    let top = names_in(root, "");
    let is_code = is_code(root, &top);
    let atlas = new_map_folder(root);
    let allowance = Allowance::of_a_pick();
    let map = map_place(root, &top, &allowance).or_else(|| {
        // The folder Create made, before its first note: picking the project again goes on in it.
        // Documents with an empty folder of that name wait for nothing.
        (is_code && atlas == NewMapFolder::Empty).then(|| MAP_PLACES[0].to_string())
    });
    let map_elsewhere = (map.is_none())
        .then(|| map_elsewhere(root, &top, &allowance))
        .flatten();
    let holds_concepts = match &map {
        Some(place) => holds_concepts(root, &top, place, &allowance),
        None => map_elsewhere.is_some(),
    };
    PickedFolder {
        is_code,
        map_elsewhere,
        holds_concepts,
        atlas_taken: map.as_deref() != Some(MAP_PLACES[0]) && atlas == NewMapFolder::Taken,
        map,
    }
}

/// [`PickedFolder::map`] of a folder that is looked at beside many others: the same places and the same
/// signs, at most 8 MB of notes read in all, and none downloaded.
pub fn map_beside_others(root: &VaultRoot) -> Result<Option<String>, InTheCloud> {
    let allowance = Allowance::beside_others();
    let map = map_place(root, &names_in(root, ""), &allowance);
    if map.is_none() && allowance.has_left_some.get() {
        return Err(InTheCloud);
    }
    Ok(map)
}

/// What stands where a new map would be made.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum NewMapFolder {
    Missing,
    Empty,
    Taken,
}

/// Hidden files count: a folder with only `.git` in it is somebody's, and so is one that may not be
/// listed.
fn new_map_folder(root: &VaultRoot) -> NewMapFolder {
    match root.list_names(MAP_PLACES[0], MAX_NAMES) {
        Ok(names) if names.iter().all(|entry| entry.name == FINDER_FILE) => NewMapFolder::Empty,
        Err(error) if error.kind() == ErrorKind::NotFound => NewMapFolder::Missing,
        Ok(_) | Err(_) => NewMapFolder::Taken,
    }
}

fn map_place(root: &VaultRoot, top: &[ListedName], allowance: &Allowance) -> Option<String> {
    // The folder's own concepts come first: a map may hold a folder called `atlas` of its own.
    if holds_map_notes(root, own_note_folders(top), allowance, &ANY_MAP_NOTE) {
        return Some(String::new());
    }
    MAP_PLACES
        .iter()
        .find(|place| {
            let below = std::iter::once((**place, true));
            holds_map_notes(root, below, allowance, &ANY_MAP_NOTE) || holds_records(root, place)
        })
        .copied()
        // A talk about code leaves its records beside the code, and that makes no map of it.
        .or_else(|| (holds_records(root, "") && !is_code(root, top)).then_some(""))
        .map(str::to_string)
}

/// Where the picked folder keeps the notes of its own map: beside each other, and in the folders of a map.
fn own_note_folders(top: &[ListedName]) -> impl Iterator<Item = (&'static str, bool)> {
    let filed = NOTE_FOLDERS.iter().filter(|folder| {
        top.iter()
            .any(|entry| entry.is_folder && entry.name == **folder)
    });
    std::iter::once(("", false)).chain(filed.map(|folder| (*folder, true)))
}

fn holds_concepts(
    root: &VaultRoot,
    top: &[ListedName],
    place: &str,
    allowance: &Allowance,
) -> bool {
    if place.is_empty() {
        holds_map_notes(root, own_note_folders(top), allowance, &[MapNote::Concept])
    } else {
        let below = std::iter::once((place, true));
        holds_map_notes(root, below, allowance, &[MapNote::Concept])
    }
}

/// The first folder, in name order, that files a map's notes as a map does: in `domains`,
/// `capabilities` and the like right below it. One with a build of its own is a project instead.
/// Looks directly below the picked folder, then in its `docs`.
fn map_elsewhere(root: &VaultRoot, top: &[ListedName], allowance: &Allowance) -> Option<String> {
    let beside = top.iter().map(|entry| (entry, String::new()));
    let documents = names_in(root, DOCUMENT_FOLDERS[0]);
    let in_documents = documents
        .iter()
        .map(|entry| (entry, DOCUMENT_FOLDERS[0].to_string()));
    beside
        .chain(in_documents)
        .filter(|(entry, _)| entry.is_folder && !is_borrowed(&entry.name))
        .map(|(entry, above)| below(&above, &entry.name))
        .find(|folder| {
            let names = names_in(root, folder);
            let filed: Vec<String> = names
                .iter()
                .filter(|entry| entry.is_folder && NOTE_FOLDERS.contains(&entry.name.as_str()))
                .map(|entry| below(folder, &entry.name))
                .collect();
            !holds_build_file(&names)
                && holds_map_notes(
                    root,
                    filed.iter().map(|path| (path.as_str(), true)),
                    allowance,
                    &ANY_MAP_NOTE,
                )
        })
}

/// A map with no concept yet, once opened, holds only the app's records.
fn holds_records(root: &VaultRoot, folder: &str) -> bool {
    root.list_names(folder, MAX_NAMES).is_ok_and(|names| {
        names
            .iter()
            .any(|entry| entry.is_folder && entry.name == RECORDS_FOLDER)
    })
}

/// What a note of a map says it is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum MapNote {
    /// The map's own README.
    Readme,
    /// What stands there before the code is read: the project's own note, or an example of the starter.
    Beginning,
    /// A concept, or an organization document.
    Concept,
}

const ANY_MAP_NOTE: [MapNote; 3] = [MapNote::Readme, MapNote::Beginning, MapNote::Concept];

/// Whether a note in one of `folders` says it is one of `wanted`, each with whether its subfolders count.
/// A project below that has its own build file, or its own place for a map, answers for itself.
fn holds_map_notes<'a>(
    root: &VaultRoot,
    folders: impl Iterator<Item = (&'a str, bool)>,
    allowance: &Allowance,
    wanted: &[MapNote],
) -> bool {
    let mut pending: VecDeque<(String, bool)> = folders
        .map(|(folder, deep)| (folder.to_string(), deep))
        .collect();
    let mut notes_left = MAX_NOTES_READ;
    let mut names_left = MAX_NAMES;
    while let Some((folder, deep)) = pending.pop_front() {
        let names = names_in(root, &folder);
        if deep
            && folder.contains('/')
            && !MAP_PLACES.contains(&folder.as_str())
            && holds_build_file(&names)
        {
            continue;
        }
        for entry in names {
            if notes_left == 0 || names_left == 0 {
                return false;
            }
            names_left -= 1;
            let path = below(&folder, &entry.name);
            if entry.is_folder {
                if deep && !is_map_place_of_another(&path) {
                    pending.push_back((path, true));
                }
            } else if is_note_file(&entry.name) {
                notes_left -= 1;
                if map_note(root, &path, allowance).is_some_and(|note| wanted.contains(&note)) {
                    return true;
                }
            }
        }
    }
    false
}

/// `docs/ontology` or `atlas` further down keeps the map of the project it stands in.
fn is_map_place_of_another(path: &str) -> bool {
    MAP_PLACES.iter().any(|place| {
        path.strip_suffix(place)
            .is_some_and(|above| above.ends_with('/'))
    })
}

fn holds_build_file(names: &[ListedName]) -> bool {
    names.iter().any(|entry| is_a_build_file(&entry.name))
}

/// Whether a file of this name says its folder is built as a program.
pub fn is_a_build_file(name: &str) -> bool {
    BUILD_FILES.contains(&name) || has_extension(name, &BUILD_EXTENSIONS)
}

/// What the note's own frontmatter says it is, when it is a map's.
fn map_note(root: &VaultRoot, path: &str, allowance: &Allowance) -> Option<MapNote> {
    let file = root.confined_file(Path::new(path))?;
    if !allowance.may_open(&file) {
        return None;
    }
    // The same bound as every other reader of notes: this look runs before the folder is opened.
    let is_readable = file
        .stamp()
        .is_ok_and(|stamp| stamp.is_some_and(|stamp| allowance.takes(stamp.size())));
    if !is_readable {
        return None;
    }
    let snapshot = file.read_snapshot().ok().flatten()?;
    let note = Document::from_bytes(snapshot.bytes);
    let frontmatter = note.frontmatter();
    let kind = frontmatter.text("kind").map(str::trim);
    let is_organization_note = path.split('/').any(|part| part == ORGANIZATION_DIR)
        && frontmatter
            .text("type")
            .is_some_and(|name| DocumentType::parse(name.trim()).is_some());
    if is_organization_note {
        return Some(MapNote::Concept);
    }
    match kind? {
        README_KIND => Some(MapNote::Readme),
        PROJECT_KIND => Some(MapNote::Beginning),
        kind if MAP_KINDS.contains(&kind) => {
            let title = frontmatter.text("title").unwrap_or_default();
            let is_example = is_starter_example(slug_in_map(path), kind, title);
            Some(if is_example {
                MapNote::Beginning
            } else {
                MapNote::Concept
            })
        }
        _ => None,
    }
}

/// The note's address inside its map: the folder of its kind and its name, wherever the map stands.
fn slug_in_map(path: &str) -> &str {
    let slug = path.strip_suffix(".md").unwrap_or(path);
    let from = slug.rmatch_indices('/').nth(1).map_or(0, |(at, _)| at + 1);
    &slug[from..]
}

fn is_code(root: &VaultRoot, top: &[ListedName]) -> bool {
    if holds_build_file(top) {
        return true;
    }
    let (mut sources, mut notes, mut names_left) = (0_usize, 0_usize, MAX_NAMES);
    let mut pending = VecDeque::from([String::new()]);
    while let Some(folder) = pending.pop_front() {
        for entry in names_in(root, &folder) {
            if names_left == 0 {
                return sources > notes;
            }
            names_left -= 1;
            let name = entry.name.as_str();
            if !entry.is_folder {
                sources += usize::from(name == PACKAGE_LIST || is_source_file(name));
                // The README on top tells of the repository, so one of a single script is code.
                let is_its_readme = folder.is_empty() && name.eq_ignore_ascii_case("README.md");
                notes += usize::from(is_note_file(name) && !is_its_readme);
                continue;
            }
            if holds_own_work(&folder, name) {
                pending.push_back(below(&folder, name));
            }
        }
    }
    sources > notes
}

/// Whether a file of this name is source code.
pub fn is_source_file(name: &str) -> bool {
    has_extension(name, &SOURCE_EXTENSIONS)
}

/// Whether source files under `name`, standing in `folder`, are the project's own work.
pub(crate) fn holds_own_work(folder: &str, name: &str) -> bool {
    let is_documents = folder.is_empty() && DOCUMENT_FOLDERS.contains(&name);
    !is_documents && !is_borrowed(name)
}

/// Whether a folder of this name holds other people's code.
pub fn is_borrowed(name: &str) -> bool {
    BORROWED_FOLDERS.contains(&name)
}

pub fn is_note_file(name: &str) -> bool {
    has_extension(name, &["md"])
}

/// The names a map could be read from, in name order: nothing hidden, and no folder a package
/// manager or a build writes.
pub(crate) fn names_in(root: &VaultRoot, folder: &str) -> Vec<ListedName> {
    let mut names = root.list_names(folder, MAX_NAMES).unwrap_or_default();
    names.retain(|entry| {
        let is_skipped = entry.is_folder && vault_walk_skips_folder(&entry.name);
        !entry.name.starts_with('.') && !is_skipped
    });
    names.sort_by(|left, right| left.name.cmp(&right.name));
    names
}

pub(crate) fn below(folder: &str, name: &str) -> String {
    if folder.is_empty() {
        name.to_string()
    } else {
        format!("{folder}/{name}")
    }
}

fn has_extension(name: &str, extensions: &[&str]) -> bool {
    name.rsplit_once('.').is_some_and(|(stem, extension)| {
        !stem.is_empty()
            && extensions
                .iter()
                .any(|known| extension.eq_ignore_ascii_case(known))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use open_folder::{SentFile, SentFolder};

    const CONCEPT: &str = "---\nkind: domain\ntitle: Pay\n---\n";
    const PROSE: &str = "# Read me first\n";

    fn picked(files: &[(&str, &str)]) -> PickedFolder {
        use base64::Engine;
        let files: Vec<SentFile> = files
            .iter()
            .map(|(path, text)| SentFile {
                relative_path: (*path).to_string(),
                mtime_ms: 1,
                bytes: Some(base64::engine::general_purpose::STANDARD.encode(text)),
            })
            .collect();
        read_picked_folder(SentFolder::new(&files).expect("files").root())
    }

    fn map_of(files: &[(&str, &str)]) -> Option<String> {
        picked(files).map
    }

    #[test]
    fn beside_others_a_map_is_found_past_long_notes_that_are_not_read() {
        let long = format!("---\nkind: domain\n---\n{}", "word ".repeat(60_000));
        let sent = |files: Vec<(String, &str)>| {
            use base64::Engine;
            let files: Vec<SentFile> = (files.into_iter())
                .map(|(relative_path, text)| SentFile {
                    relative_path,
                    mtime_ms: 1,
                    bytes: Some(base64::engine::general_purpose::STANDARD.encode(text)),
                })
                .collect();
            SentFolder::new(&files).expect("files")
        };
        let found = |files| map_beside_others(sent(files).root());
        let domain = ("atlas/domains/pay.md".to_string(), CONCEPT);
        assert_eq!(
            found(vec![("export.md".into(), &long), domain.clone()]),
            Ok(Some("atlas".into()))
        );
        assert_eq!(found(vec![("export.md".into(), &long)]), Ok(None));
        // Together they are more than may be read, whatever each one is.
        let prose = "word ".repeat(50_000);
        let exports = || (0..40).map(|at| (format!("export-{at}.md"), prose.as_str()));
        assert_eq!(
            found(exports().chain([domain]).collect()),
            Ok(Some("atlas".into()))
        );
        let full = format!("---\nkind: domain\n---\n{prose}");
        let filed = ("atlas/domains/pay.md".to_string(), full.as_str());
        assert_eq!(found(vec![filed.clone()]), Ok(Some("atlas".into())));
        assert_eq!(found(exports().chain([filed]).collect()), Ok(None));
    }

    #[test]
    fn a_map_with_only_its_readme_holds_no_concept_yet() {
        let shop = ("package.json", "{}");
        let readme = "---\nkind: vault-readme\n---\n";
        for place in ["", "atlas/", "docs/ontology/"] {
            let (own, filed) = (
                format!("{place}README.md"),
                format!("{place}domains/pay.md"),
            );
            let started = picked(&[shop, (own.as_str(), readme)]);
            assert!(started.map.is_some() && !started.holds_concepts, "{place}");
            let with_concept = picked(&[shop, (own.as_str(), readme), (filed.as_str(), CONCEPT)]);
            assert!(
                with_concept.map.is_some() && with_concept.holds_concepts,
                "{place}"
            );
        }
        assert!(picked(&[shop, ("docs-map/domains/pay.md", CONCEPT)]).holds_concepts);
        assert!(!picked(&[shop]).holds_concepts);
    }

    #[test]
    fn the_starters_own_examples_are_no_concepts_of_the_code() {
        let shop = ("package.json", "{}");
        let project = "---\nkind: project\ntitle: My project\n---\n";
        let example = "---\nkind: capability\ntitle: Example capability\n---\n";
        for place in ["", "atlas/", "docs/ontology/"] {
            let own = format!("{place}project.md");
            let copied = format!("{place}capabilities/example-capability.md");
            let written = format!("{place}capabilities/pay.md");
            let starter = [shop, (own.as_str(), project), (copied.as_str(), example)];
            let look = picked(&starter);
            assert!(look.map.is_some() && !look.holds_concepts, "{place}");
            let filled = [starter.as_slice(), &[(written.as_str(), CONCEPT)]].concat();
            assert!(picked(&filled).holds_concepts, "{place}");
        }
    }

    #[test]
    fn a_map_is_what_its_notes_say_and_never_a_readme_or_a_folder_name() {
        let shop = ("package.json", "{}");
        let atlas = Some("atlas".to_string());
        let beside_docs = Some("docs/ontology".to_string());
        let own = Some(String::new());
        assert_eq!(map_of(&[shop, ("atlas/domains/pay.md", CONCEPT)]), atlas);
        assert_eq!(
            map_of(&[shop, ("docs/ontology/domains/pay.md", CONCEPT)]),
            beside_docs
        );
        let readme = "---\nkind: vault-readme\n---\n";
        assert_eq!(map_of(&[shop, ("atlas/README.md", readme)]), atlas);
        assert_eq!(map_of(&[("domains/pay.md", CONCEPT)]), own);
        assert_eq!(
            map_of(&[("organization/roles/lead.md", "---\ntype: role\n---\n")]),
            own
        );
        assert_eq!(
            map_of(&[(".ontology-atlas/a.json", "{}"), ("notes.md", PROSE)]),
            own
        );
        for no_map in [
            // What a talk about code leaves beside it.
            [shop, (".ontology-atlas/.gitignore", "*")],
            [shop, ("atlas/README.md", PROSE)],
            [shop, ("atlas/index.ts", "")],
            [shop, ("docs/ontology/what-is-an-ontology.md", PROSE)],
            [shop, ("domains/README.md", PROSE)],
            [shop, ("projects/web/index.ts", "")],
            [shop, ("wiki/setup.md", PROSE)],
            [shop, ("samples/shop/domains/pay.md", CONCEPT)],
            [shop, ("projects/web/atlas/project.md", CONCEPT)],
            [
                ("README.md", PROSE),
                ("atlas/docs/ontology/pay.md", CONCEPT),
            ],
            [shop, ("organization/about.md", "---\ntype: page\n---\n")],
        ] {
            assert_eq!(map_of(&no_map), None, "{no_map:?}");
        }
    }

    #[test]
    fn a_map_under_a_name_of_its_own_is_named_apart_from_the_map_that_opens() {
        let shop = ("package.json", "{}");
        let elsewhere = |files: &[(&str, &str)]| {
            let folder = picked(files);
            assert!(
                folder.map.is_none() || folder.map_elsewhere.is_none(),
                "{files:?}"
            );
            folder.map_elsewhere
        };
        let named = |name: &str| Some(name.to_string());
        assert_eq!(
            elsewhere(&[shop, ("docs-map/domains/pay.md", CONCEPT)]),
            named("docs-map")
        );
        assert_eq!(
            elsewhere(&[shop, ("docs/meaning/capabilities/a/pay.md", CONCEPT)]),
            named("docs/meaning")
        );
        assert_eq!(
            elsewhere(&[
                shop,
                (".ontology-atlas/.gitignore", "*"),
                ("docs-map/domains/pay.md", CONCEPT)
            ]),
            named("docs-map"),
            "after a talk about the code"
        );
        for none in [
            [shop, ("samples/shop/domains/pay.md", CONCEPT)],
            [shop, ("docs-map/domains/README.md", PROSE)],
            [shop, ("notes/pay.md", CONCEPT)],
            [shop, ("vendor/domains/pay.md", CONCEPT)],
            [shop, ("atlas/domains/pay.md", CONCEPT)],
        ] {
            assert_eq!(elsewhere(&none), None, "{none:?}");
        }
        let project = [
            shop,
            ("web/package.json", "{}"),
            ("web/domains/pay.md", CONCEPT),
        ];
        assert_eq!(elsewhere(&project), None, "a project of its own");
    }

    #[test]
    fn a_project_below_answers_for_itself() {
        let monorepo = [
            ("package.json", "{}"),
            ("projects/web/package.json", "{}"),
            ("projects/web/domains/pay.md", CONCEPT),
        ];
        assert_eq!(map_of(&monorepo), None);
    }

    #[test]
    fn a_project_called_atlas_is_told_from_the_map_folder_of_that_name() {
        let project = [
            ("README.md", PROSE),
            ("package.json", "{}"),
            ("docs/ontology/project.md", "---\nkind: project\n---\n"),
        ];
        assert_eq!(map_of(&project), Some("docs/ontology".to_string()));
        let map = [("domains/pay.md", CONCEPT), ("atlas/naming.md", CONCEPT)];
        assert_eq!(map_of(&map), Some(String::new()));
    }

    #[test]
    fn code_is_told_by_a_build_file_or_by_its_source_files() {
        let code = |files: &[(&str, &str)]| picked(files).is_code;
        assert!(code(&[("README.md", PROSE), ("Cargo.toml", "")]));
        assert!(code(&[("Shop.sln", "")]));
        assert!(code(&[
            ("README.md", PROSE),
            ("tool/run.py", ""),
            ("tool/read.py", "")
        ]));
        assert!(code(&[
            ("run.sh", ""),
            ("docs/a.md", PROSE),
            ("docs/b.md", PROSE),
            ("docs/c.md", PROSE),
        ]));
        assert!(!code(&[("README.md", PROSE)]));
        assert!(code(&[("README.md", PROSE), ("src/cart.js", "")]));
        assert!(!code(&[("plan.md", PROSE), ("src/cart.js", "")]));
        assert!(!code(&[
            ("a/README.md", PROSE),
            ("b/README.md", PROSE),
            ("publish.sh", "")
        ]));
        assert!(!code(&[("a.md", PROSE), ("requirements.txt", "")]));
        assert!(code(&[
            ("a.md", PROSE),
            ("requirements.txt", ""),
            ("app.py", "")
        ]));
        assert!(!code(&[
            ("wiki/setup.md", PROSE),
            ("sources/a.py", ""),
            ("sources/b.py", "")
        ]));
        assert!(!code(&[
            ("a.md", PROSE),
            ("b.md", PROSE),
            ("export.py", "")
        ]));
        assert!(!code(&[
            ("a.md", PROSE),
            ("node_modules/x/a.js", ""),
            ("vendor/b.js", "")
        ]));
        assert!(!code(&[]));
    }

    #[test]
    fn an_atlas_folder_of_code_is_taken_and_a_map_or_an_empty_one_is_not() {
        let taken = |files: &[(&str, &str)]| picked(files).atlas_taken;
        assert!(taken(&[("atlas/index.ts", "")]));
        assert!(!taken(&[("atlas/domains/pay.md", CONCEPT)]));
        assert!(!taken(&[("src/index.ts", "")]));
    }
}
