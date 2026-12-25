//! What a folder is by the names in it alone.

use confined_files::{ProbeEntry, vault_walk_skips_folder};
use folder_answers::picked_folder::{
    NOTE_FOLDERS, RECORDS_FOLDER, is_a_build_file, is_borrowed, is_note_file, is_source_file,
};

/// Folders macOS shows as one file, and `Library`, which holds what apps keep.
const PACKAGES: [&str; 12] = [
    "app",
    "appex",
    "bundle",
    "framework",
    "kext",
    "musiclibrary",
    "photoslibrary",
    "plugin",
    "sparsebundle",
    "tvlibrary",
    "xcodeproj",
    "xcworkspace",
];
const LIBRARY: &str = "Library";
/// Documents beside Markdown that Atlas can read a wiki from.
const DOCUMENTS: [&str; 13] = [
    "csv", "doc", "docx", "eml", "hwp", "hwpx", "odt", "pdf", "ppt", "pptx", "txt", "xls", "xlsx",
];
/// What Git keeps in a repository's own folder. A bare one may hold its worktrees beside these.
const GITS_OWN: [&str; 9] = [
    "branches",
    "hooks",
    "info",
    "lfs",
    "logs",
    "modules",
    "objects",
    "refs",
    "worktrees",
];
const FINDER_FILE: &str = ".DS_Store";

/// By its build file, first match first: a TypeScript project has a `package.json` too.
const LANGUAGE_BY_FILE: [(&str, &str); 23] = [
    ("tsconfig.json", "TypeScript"),
    ("tsconfig.base.json", "TypeScript"),
    ("deno.json", "TypeScript"),
    ("Cargo.toml", "Rust"),
    ("go.mod", "Go"),
    ("pyproject.toml", "Python"),
    ("setup.py", "Python"),
    ("Pipfile", "Python"),
    ("requirements.txt", "Python"),
    ("Gemfile", "Ruby"),
    ("composer.json", "PHP"),
    ("Package.swift", "Swift"),
    ("pubspec.yaml", "Dart"),
    ("mix.exs", "Elixir"),
    ("build.sbt", "Scala"),
    ("build.zig", "Zig"),
    ("CMakeLists.txt", "C++"),
    ("meson.build", "C++"),
    ("pom.xml", "Java"),
    ("build.gradle", "Java"),
    ("build.gradle.kts", "Kotlin"),
    ("settings.gradle", "Java"),
    ("package.json", "JavaScript"),
];
const LANGUAGE_BY_EXTENSION: [(&str, &str); 33] = [
    ("c", "C"),
    ("cc", "C++"),
    ("clj", "Clojure"),
    ("cpp", "C++"),
    ("cs", "C#"),
    ("csproj", "C#"),
    ("dart", "Dart"),
    ("erl", "Erlang"),
    ("ex", "Elixir"),
    ("fs", "F#"),
    ("go", "Go"),
    ("h", "C"),
    ("hs", "Haskell"),
    ("ipynb", "Python"),
    ("java", "Java"),
    ("jl", "Julia"),
    ("js", "JavaScript"),
    ("jsx", "JavaScript"),
    ("kt", "Kotlin"),
    ("lua", "Lua"),
    ("m", "Objective-C"),
    ("mjs", "JavaScript"),
    ("php", "PHP"),
    ("py", "Python"),
    ("r", "R"),
    ("rb", "Ruby"),
    ("rs", "Rust"),
    ("scala", "Scala"),
    ("sh", "Shell"),
    ("sln", "C#"),
    ("swift", "Swift"),
    ("ts", "TypeScript"),
    ("tsx", "TypeScript"),
];

/// What the names right in a folder say of it.
#[expect(
    clippy::struct_excessive_bools,
    reason = "each says that a name is there, and any of them may be"
)]
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct NamesIn {
    pub(crate) has_git_entry: bool,
    pub(crate) has_build_file: bool,
    pub(crate) has_records: bool,
    pub(crate) sources: usize,
    pub(crate) documents: usize,
    pub(crate) is_empty: bool,
    /// Folders worth a look, by name.
    pub(crate) folders: Vec<String>,
}

impl NamesIn {
    pub(crate) fn of(entries: &[ProbeEntry]) -> Self {
        let has = |name: &str, is_directory: bool| {
            entries
                .iter()
                .any(|entry| entry.is_directory == is_directory && entry.name == name)
        };
        let files = || entries.iter().filter(|entry| !entry.is_directory);
        let mut folders: Vec<String> = entries
            .iter()
            .filter(|entry| entry.is_directory && is_worth_a_look(&entry.name))
            .map(|entry| entry.name.clone())
            .collect();
        folders.sort();
        let is_bare_repository = has("HEAD", false) && has("objects", true) && has("refs", true);
        if is_bare_repository {
            folders.retain(|name| !GITS_OWN.contains(&name.as_str()));
        }
        Self {
            has_git_entry: entries.iter().any(|entry| entry.name == ".git"),
            has_build_file: entries.iter().any(|entry| is_a_build_file(&entry.name)),
            has_records: has(RECORDS_FOLDER, true),
            sources: files().filter(|file| is_source_file(&file.name)).count(),
            documents: files().filter(|file| is_document(&file.name)).count(),
            is_empty: entries.iter().all(|entry| entry.name == FINDER_FILE),
            folders,
        }
    }

    /// Its own files say that this is code.
    pub(crate) const fn is_code(&self) -> bool {
        self.has_build_file || self.sources > self.documents
    }
}

fn is_document(name: &str) -> bool {
    is_note_file(name)
        || extension_of(name).is_some_and(|extension| DOCUMENTS.contains(&extension.as_str()))
}

/// Not hidden, not what a package manager or a build writes, and no folder that stands for a file.
fn is_worth_a_look(name: &str) -> bool {
    let is_package =
        extension_of(name).is_some_and(|extension| PACKAGES.contains(&extension.as_str()));
    !(name.starts_with('.')
        || name == LIBRARY
        || is_package
        || is_borrowed(name)
        || vault_walk_skips_folder(name))
}

fn extension_of(name: &str) -> Option<String> {
    let (stem, extension) = name.rsplit_once('.')?;
    (!stem.is_empty()).then(|| extension.to_ascii_lowercase())
}

/// Whether the names of a map's folder say that notes were filed there.
pub(crate) fn holds_a_map(entries: &[ProbeEntry]) -> bool {
    entries.iter().any(|entry| {
        entry.is_directory
            && (entry.name == RECORDS_FOLDER || NOTE_FOLDERS.contains(&entry.name.as_str()))
    })
}

/// The language of a project by the names at its top, else by most of the source files given.
pub(crate) fn language_of<'a>(
    top: &'a [ProbeEntry],
    sources: impl Iterator<Item = &'a ProbeEntry>,
) -> Option<&'static str> {
    let by_file = LANGUAGE_BY_FILE
        .iter()
        .find(|(name, _)| top.iter().any(|entry| entry.name == *name));
    if let Some((_, language)) = by_file {
        return Some(language);
    }
    let mut counts: Vec<(&'static str, usize)> = Vec::new();
    for entry in top.iter().chain(sources) {
        let Some(language) = language_by_extension(&entry.name) else {
            continue;
        };
        match counts.iter_mut().find(|(name, _)| *name == language) {
            Some((_, count)) => *count += 1,
            None => counts.push((language, 1)),
        }
    }
    counts.sort_by(|left, right| right.1.cmp(&left.1).then(left.0.cmp(right.0)));
    counts.first().map(|(language, _)| *language)
}

fn language_by_extension(name: &str) -> Option<&'static str> {
    let extension = extension_of(name)?;
    LANGUAGE_BY_EXTENSION
        .iter()
        .find(|(known, _)| *known == extension)
        .map(|(_, language)| *language)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entries(names: &[&str]) -> Vec<ProbeEntry> {
        names
            .iter()
            .map(|name| ProbeEntry {
                name: name.trim_end_matches('/').to_string(),
                is_directory: name.ends_with('/'),
            })
            .collect()
    }

    #[test]
    fn a_look_leaves_out_hidden_borrowed_and_packaged_folders() {
        let names = NamesIn::of(&entries(&[
            "shop/",
            "node_modules/",
            "target/",
            ".cache/",
            "Photos.photoslibrary/",
            "Atlas.app/",
            "Library/",
            "a.b/",
        ]));
        assert_eq!(names.folders, ["a.b", "shop"]);
    }

    #[test]
    fn a_language_is_told_by_the_build_file_before_the_files_around_it() {
        let of = |top: &[&str]| language_of(&entries(top), std::iter::empty());
        assert_eq!(of(&["package.json", "tsconfig.json"]), Some("TypeScript"));
        assert_eq!(of(&["package.json", "a.py", "b.py"]), Some("JavaScript"));
        assert_eq!(of(&["a.py", "b.py", "run.sh"]), Some("Python"));
        assert_eq!(of(&["README.md"]), None);
    }

    #[test]
    fn a_folder_of_documents_is_no_code_and_a_git_folder_is_no_project() {
        assert!(!NamesIn::of(&entries(&["a.md", "b.pdf", "sort.py"])).is_code());
        assert!(NamesIn::of(&entries(&["a.md", "main.py", "bot.py"])).is_code());
        // A bare repository may hold its worktrees beside what is Git's.
        let bare = NamesIn::of(&entries(&["HEAD", "objects/", "refs/", "hooks/", "main/"]));
        assert_eq!(bare.folders, ["main"]);
        assert!(NamesIn::of(&entries(&[".DS_Store"])).is_empty);
    }
}
