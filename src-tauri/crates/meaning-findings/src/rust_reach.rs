//! Whether a Rust file reaches another Rust file through its crate. A caller in another crate
//! names what the provider's crate exports (`use project_source::inspect_project_source`), not the
//! provider's file, so a file-name match misses most Rust dependencies.
//!
//! A `.rs` provider is reached when one path the consumer writes (a `use` tree, or a path in code
//! that starts with a crate name or `crate`) resolves into the provider's crate and either walks
//! the provider's module path (`project_source::source_probe::...`) or names an item the provider
//! file declares `pub` or re-exports with `pub use`. The provider's crate is the nearest
//! `Cargo.toml` with a `[package]` above it, named as code spells it (`[lib] name`, else the
//! package name with `-` as `_`). Only the two files and the manifests above them are read, never
//! the rest of a crate, so a re-export chain through a third file is not followed, and a
//! dependency renamed in a manifest (`alias = { package = "..." }`) is not recognised.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::LazyLock;

use confined_files::{EntryKind, SourceFiles};
use regex::Regex;

fn pattern(text: &str) -> Regex {
    // The patterns are written here and checked by the tests below; none can fail to compile.
    Regex::new(text).expect("a Rust pattern of this module is a valid literal")
}

/// A `use` declaration, any visibility, up to its `;`. The class holds no `(`, `;`, `=` or quote,
/// so a run never crosses into code.
static USE_DECLARATION: LazyLock<Regex> = LazyLock::new(|| {
    pattern(r"(?m)^[ \t]*(pub(?:\([^)\n]*\))?\s+)?use\s+((?:::)?[\w:{}\s,*]*?[\w}*])\s*;")
});
/// A path in code that starts with a name and walks at least one `::`.
static CODE_PATH: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"(?:^|[^\w:])((?:[A-Za-z_]\w*::)+[A-Za-z_]\w*)"));
static PUBLIC_ITEM: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r#"(?m)^[ \t]*pub(?:\([^)\n]*\))?\s+(?:(?:async|const|unsafe|extern(?:\s+"[^"\n]*")?)\s+)*(?:fn|struct|enum|trait|type|const|static|union|mod)\s+(?:r#)?([A-Za-z_]\w*)"#,
    )
});
static MACRO_RULES: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"(?m)^[ \t]*macro_rules!\s*([A-Za-z_]\w*)"));
/// A file a Rust file takes in by a literal path: `include_str!`, `include_bytes!`, `include!`, or
/// a module's `#[path]`. Each path is relative to the folder of the file that writes it.
static INCLUDED_FILE: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r#"(?:(?-u:\b)include(?:_str|_bytes)?!\s*\(\s*"([^"\n]+)"\s*\)|#\[\s*path\s*=\s*"([^"\n]+)"\s*\])"#,
    )
});
static MANIFEST_SECTION: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"^[ \t]*\[([^\]\n]+)\][ \t]*(?:#.*)?$"));
static MANIFEST_NAME: LazyLock<Regex> =
    LazyLock::new(|| pattern(r#"^[ \t]*name[ \t]*=[ \t]*"([^"\n]+)""#));

/// A crate as code names it, and the folder its manifest is in (below the root, `/`-separated).
#[derive(Debug, Clone, PartialEq, Eq)]
struct CrateRoot {
    folder: Vec<String>,
    name: String,
}

/// Where a Rust file sits: its crate and its module path in it (`[]` for `lib.rs` or `main.rs`).
#[derive(Debug, Clone)]
struct RustPlace {
    crate_root: CrateRoot,
    module: Vec<String>,
}

/// What one validation has learned about Rust files and manifests, so each is read once.
#[derive(Default)]
pub struct RustReachCache {
    crates: HashMap<Vec<String>, Option<CrateRoot>>,
    items: HashMap<PathBuf, HashSet<String>>,
    paths: HashMap<PathBuf, Vec<Vec<String>>>,
}

/// The parts of a path below the root, as written there.
fn parts_of(below_root: &Path) -> Vec<String> {
    below_root
        .components()
        .map(|part| part.as_os_str().to_string_lossy().into_owned())
        .collect()
}

fn joined(parts: &[String]) -> PathBuf {
    parts.iter().collect()
}

/// The name code uses for the crate `manifest` declares, or `None` for a manifest with no
/// `[package]` (a workspace's own).
fn crate_name_in(manifest: &str) -> Option<String> {
    let mut section = String::new();
    let mut package = None;
    let mut library = None;
    for line in manifest.lines() {
        if let Some(captures) = MANIFEST_SECTION.captures(line) {
            section = captures
                .get(1)
                .map_or("", |name| name.as_str().trim())
                .to_string();
            continue;
        }
        let Some(name) = MANIFEST_NAME
            .captures(line)
            .and_then(|captures| captures.get(1))
            .map(|name| name.as_str().to_string())
        else {
            continue;
        };
        match section.as_str() {
            "package" => package = package.or(Some(name)),
            "lib" => library = library.or(Some(name)),
            _ => {}
        }
    }
    package.as_ref()?;
    library.or(package).map(|name| name.replace('-', "_"))
}

impl RustReachCache {
    fn crate_of(&mut self, source: &dyn SourceFiles, file: &[String]) -> Option<CrateRoot> {
        let mut folder: Vec<String> = file.get(..file.len().checked_sub(1)?)?.to_vec();
        let mut walked: Vec<Vec<String>> = Vec::new();
        let found = loop {
            if let Some(known) = self.crates.get(&folder) {
                break known.clone();
            }
            walked.push(folder.clone());
            let mut manifest = folder.clone();
            manifest.push("Cargo.toml".to_string());
            let place = source.root().join(joined(&manifest));
            let declared = match source.kind(&place) {
                Ok(Some(EntryKind::File)) => source
                    .read_text(&place)
                    .ok()
                    .and_then(|text| crate_name_in(&text))
                    .map(|name| CrateRoot {
                        folder: folder.clone(),
                        name,
                    }),
                _ => None,
            };
            if declared.is_some() || folder.pop().is_none() {
                break declared;
            }
        };
        for folder in walked {
            self.crates.insert(folder, found.clone());
        }
        found
    }

    fn place_of(&mut self, source: &dyn SourceFiles, file: &[String]) -> Option<RustPlace> {
        let crate_root = self.crate_of(source, file)?;
        let inside = file.get(crate_root.folder.len()..)?;
        let (first, rest) = inside.split_first()?;
        if first != "src" {
            return None;
        }
        let (name, folders) = rest.split_last()?;
        let stem = name.strip_suffix(".rs")?;
        let mut module: Vec<String> = folders.to_vec();
        let at_root = folders.is_empty() && (stem == "lib" || stem == "main");
        if !at_root && stem != "mod" {
            module.push(stem.to_string());
        }
        Some(RustPlace { crate_root, module })
    }
}

/// Every path a `use` tree names, `self` folded into its prefix, an alias and a glob dropped.
fn paths_of_use_tree(tree: &str) -> Vec<Vec<String>> {
    let mut tokens: Vec<String> = Vec::new();
    let mut word = String::new();
    let characters: Vec<char> = tree.chars().collect();
    let mut index = 0;
    while let Some(&character) = characters.get(index) {
        let token = match character {
            ':' if characters.get(index + 1) == Some(&':') => Some("::"),
            '{' => Some("{"),
            '}' => Some("}"),
            ',' => Some(","),
            '*' => Some("*"),
            _ => None,
        };
        if token.is_some() || character.is_whitespace() {
            if !word.is_empty() {
                tokens.push(std::mem::take(&mut word));
            }
            if let Some(token) = token {
                index += token.len();
                tokens.push(token.to_string());
                continue;
            }
        } else {
            word.push(character);
        }
        index += 1;
    }
    if !word.is_empty() {
        tokens.push(word);
    }
    let mut paths = Vec::new();
    let mut at = 0;
    tree_paths(&tokens, &mut at, &[], &mut paths);
    paths
}

fn tree_paths(tokens: &[String], at: &mut usize, prefix: &[String], paths: &mut Vec<Vec<String>>) {
    let mut path: Vec<String> = prefix.to_vec();
    while let Some(token) = tokens.get(*at) {
        match token.as_str() {
            "::" => *at += 1,
            "{" => {
                *at += 1;
                while let Some(next) = tokens.get(*at) {
                    match next.as_str() {
                        "}" => {
                            *at += 1;
                            break;
                        }
                        "," => *at += 1,
                        _ => tree_paths(tokens, at, &path, paths),
                    }
                }
                return;
            }
            "*" => {
                *at += 1;
                return;
            }
            "," | "}" => break,
            "as" => {
                // `a as b`: the alias names nothing in the provider; skip it.
                *at += 2;
            }
            "self" if path.len() == prefix.len() && !prefix.is_empty() => *at += 1,
            name => {
                path.push(name.to_string());
                *at += 1;
            }
        }
    }
    if path.len() > prefix.len() || (!prefix.is_empty() && path == prefix) {
        paths.push(path);
    }
}

/// The paths `text` writes: each `use` tree in full, and each path in code that starts with a
/// name. Lines that start as comments are skipped.
fn written_paths(text: &str) -> Vec<Vec<String>> {
    let mut paths = Vec::new();
    for captures in USE_DECLARATION.captures_iter(text) {
        if let Some(tree) = captures.get(2) {
            paths.extend(paths_of_use_tree(tree.as_str()));
        }
    }
    for line in text.lines() {
        let code = line.trim_start();
        if code.starts_with("//") {
            continue;
        }
        for captures in CODE_PATH.captures_iter(line) {
            if let Some(found) = captures.get(1) {
                paths.push(found.as_str().split("::").map(str::to_string).collect());
            }
        }
    }
    paths
}

/// The names `text` makes public: its `pub` items, its macros, and the leaves of its `pub use`.
fn public_names(text: &str) -> HashSet<String> {
    let mut names: HashSet<String> = PUBLIC_ITEM
        .captures_iter(text)
        .chain(MACRO_RULES.captures_iter(text))
        .filter_map(|captures| captures.get(1).map(|name| name.as_str().to_string()))
        .collect();
    for captures in USE_DECLARATION.captures_iter(text) {
        if captures.get(1).is_none() {
            continue;
        }
        if let Some(tree) = captures.get(2) {
            names.extend(
                paths_of_use_tree(tree.as_str())
                    .into_iter()
                    .filter_map(|path| path.last().cloned()),
            );
        }
    }
    names
}

/// `path` as the crate it starts in and the segments below that crate, for a consumer at `from`.
/// A consumer outside `src` (a test, an example, `build.rs`) has no place: it is a crate of its own,
/// so its `crate`, `self` and `super` name nothing another file declares.
fn resolve<'a>(path: &'a [String], from: Option<&'a RustPlace>) -> Option<(&'a str, Vec<&'a str>)> {
    let (first, rest) = path.split_first()?;
    let in_crate_of = |from: &'a RustPlace, module: &'a [String], rest: &'a [String]| {
        (
            from.crate_root.name.as_str(),
            module.iter().chain(rest).map(String::as_str).collect(),
        )
    };
    match first.as_str() {
        "crate" => from.map(|from| in_crate_of(from, &[], rest)),
        "self" => from.map(|from| in_crate_of(from, &from.module, rest)),
        "super" => {
            let from = from?;
            let climbs = 1 + rest.iter().take_while(|part| *part == "super").count();
            let module = from.module.get(..from.module.len().checked_sub(climbs)?)?;
            Some(in_crate_of(from, module, rest.get(climbs - 1..)?))
        }
        name => Some((name, rest.iter().map(String::as_str).collect())),
    }
}

/// Whether the Rust file `consumer` (with `text`) takes in `target` by a literal path.
pub fn includes(consumer: &Path, text: &str, target: &Path) -> bool {
    let consumer_parts = parts_of(consumer);
    let Some((_, folder)) = consumer_parts.split_last() else {
        return false;
    };
    let target_parts = parts_of(target);
    INCLUDED_FILE.captures_iter(text).any(|captures| {
        let Some(written) = captures.get(1).or_else(|| captures.get(2)) else {
            return false;
        };
        let mut place: Vec<&str> = folder.iter().map(String::as_str).collect();
        for part in written.as_str().split(['/', '\\']) {
            match part {
                "" | "." => {}
                ".." => {
                    if place.pop().is_none() {
                        return false;
                    }
                }
                name => place.push(name),
            }
        }
        place
            .iter()
            .copied()
            .eq(target_parts.iter().map(String::as_str))
    })
}

/// Whether the Rust file `consumer` (with `text`) reaches the Rust file `provider`.
pub fn reaches(
    source: &dyn SourceFiles,
    consumer: &Path,
    text: &str,
    provider: &Path,
    cache: &mut RustReachCache,
) -> bool {
    let consumer_parts = parts_of(consumer);
    let provider_parts = parts_of(provider);
    let Some(target) = cache.place_of(source, &provider_parts) else {
        return false;
    };
    if cache.crate_of(source, &consumer_parts).is_none() {
        return false;
    }
    let from = cache.place_of(source, &consumer_parts);
    let paths = cache
        .paths
        .entry(consumer.to_path_buf())
        .or_insert_with(|| written_paths(text));
    let names_into_crate: Vec<Vec<&str>> = paths
        .iter()
        .filter_map(|path| resolve(path, from.as_ref()))
        .filter(|(name, _)| *name == target.crate_root.name)
        .map(|(_, below)| below)
        .collect();
    if names_into_crate.is_empty() {
        return false;
    }
    let module: Vec<&str> = target.module.iter().map(String::as_str).collect();
    if names_into_crate
        .iter()
        .any(|below| below.len() >= module.len() && below.get(..module.len()) == Some(&module[..]))
        && (!module.is_empty() || names_into_crate.iter().any(Vec::is_empty))
    {
        return true;
    }
    let items = cache
        .items
        .entry(provider.to_path_buf())
        .or_insert_with(|| {
            let place = source.root().join(provider);
            source
                .read_text(&place)
                .map_or_default(|text| public_names(&text))
        });
    names_into_crate
        .iter()
        .any(|below| below.iter().any(|segment| items.contains(*segment)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use confined_files::{DiskSource, ScanRoots};

    #[test]
    fn an_included_file_is_found_from_the_folder_of_the_file_that_includes_it() {
        let consumer = Path::new("crates/server/src/tools/connection_info.rs");
        let text = "const GUIDES: &str = include_str!(\"../../surface/guides.json\");\n";
        assert!(includes(
            consumer,
            text,
            Path::new("crates/server/surface/guides.json")
        ));
        assert!(!includes(
            consumer,
            text,
            Path::new("crates/server/surface/tools.json")
        ));
        assert!(!includes(
            consumer,
            "include_str!(\"../../../../../x\")",
            Path::new("x")
        ));
    }

    fn strings(parts: &[&str]) -> Vec<String> {
        parts.iter().map(ToString::to_string).collect()
    }

    #[test]
    fn a_use_tree_names_each_leaf_with_its_prefix() {
        assert_eq!(
            paths_of_use_tree("vault_document::{neighbor_refs, schema::{self, Kind as K}, *}"),
            vec![
                strings(&["vault_document", "neighbor_refs"]),
                strings(&["vault_document", "schema"]),
                strings(&["vault_document", "schema", "Kind"]),
            ]
        );
        assert_eq!(
            paths_of_use_tree("::serde::Serialize"),
            vec![strings(&["serde", "Serialize"])]
        );
    }

    #[test]
    fn a_manifest_names_its_library_or_its_package_and_a_workspace_names_nothing() {
        assert_eq!(
            crate_name_in("[package]\nname = \"project-source\"\n\n[dependencies]\nname = \"x\"\n"),
            Some("project_source".to_string())
        );
        assert_eq!(
            crate_name_in("[package]\nname = \"a-b\"\n[lib]\nname = \"ab_core\"\n"),
            Some("ab_core".to_string())
        );
        assert_eq!(
            crate_name_in("[workspace]\nmembers = [\"crates/*\"]\n"),
            None
        );
    }

    #[test]
    fn public_names_are_items_macros_and_re_exported_leaves_but_not_private_items() {
        let names = public_names(
            "pub fn inspect() {}\npub(crate) struct Probe;\nfn hidden() {}\npub use crate::a::{Shown, b::Also};\nuse crate::c::NotShown;\nmacro_rules! said { () => {} }\n",
        );
        for expected in ["inspect", "Probe", "Shown", "Also", "said"] {
            assert!(names.contains(expected), "{expected} in {names:?}");
        }
        assert!(
            !names.contains("hidden") && !names.contains("NotShown"),
            "{names:?}"
        );
    }

    #[expect(
        clippy::disallowed_methods,
        reason = "the test plants a small workspace in a temporary folder, which the reads then see"
    )]
    fn crate_tree() -> (tempfile::TempDir, DiskSource) {
        let base = tempfile::tempdir().expect("temp dir");
        let real = std::fs::canonicalize(base.path()).expect("real");
        let write = |path: &str, text: &str| {
            let place = real.join(path);
            std::fs::create_dir_all(place.parent().expect("parent")).expect("folder");
            std::fs::write(place, text).expect("file");
        };
        write("Cargo.toml", "[workspace]\nmembers = [\"crates/*\"]\n");
        write(
            "crates/probe-kit/Cargo.toml",
            "[package]\nname = \"probe-kit\"\n",
        );
        write(
            "crates/probe-kit/src/lib.rs",
            "mod source_probe;\nmod receipts;\npub use source_probe::inspect_project_source;\n",
        );
        write(
            "crates/probe-kit/src/source_probe.rs",
            "pub fn inspect_project_source() {}\n",
        );
        write(
            "crates/probe-kit/src/receipts.rs",
            "pub struct Receipt;\nuse super::source_probe::inspect_project_source;\n",
        );
        write("crates/server/Cargo.toml", "[package]\nname = \"server\"\n");
        write(
            "crates/server/src/tools/connect.rs",
            "use probe_kit::inspect_project_source;\n// probe_kit::Receipt is only mentioned\n",
        );
        write(
            "crates/probe-kit/tests/probes.rs",
            "use probe_kit::inspect_project_source;\nuse crate::receipts::Receipt;\n",
        );
        write(
            "crates/server/build.rs",
            "fn main() { probe_kit::inspect_project_source(); }\n",
        );
        let root = ScanRoots::new(real.clone(), real.clone())
            .expect("roots")
            .allow(&real, "rootPath")
            .expect("allowed");
        (base, DiskSource::new(&root, 1024 * 1024))
    }

    fn reaches_on_disk(source: &DiskSource, consumer: &str, provider: &str) -> bool {
        let text = source
            .read_text(&source.root().join(consumer))
            .expect("consumer")
            .into_owned();
        reaches(
            source,
            Path::new(consumer),
            &text,
            Path::new(provider),
            &mut RustReachCache::default(),
        )
    }

    #[test]
    fn an_item_its_crate_re_exports_reaches_the_file_that_defines_it() {
        let (_base, source) = crate_tree();
        let consumer = "crates/server/src/tools/connect.rs";
        assert!(reaches_on_disk(
            &source,
            consumer,
            "crates/probe-kit/src/source_probe.rs"
        ));
        assert!(reaches_on_disk(
            &source,
            consumer,
            "crates/probe-kit/src/lib.rs"
        ));
        assert!(
            reaches_on_disk(
                &source,
                "crates/probe-kit/src/receipts.rs",
                "crates/probe-kit/src/source_probe.rs"
            ),
            "a `super::` path walks to its module"
        );
    }

    #[test]
    fn a_file_the_consumer_names_only_in_a_comment_or_not_at_all_stays_unreached() {
        let (_base, source) = crate_tree();
        assert!(
            !reaches_on_disk(
                &source,
                "crates/server/src/tools/connect.rs",
                "crates/probe-kit/src/receipts.rs"
            ),
            "a mention in a comment, and the crate alone, reach no file"
        );
        assert!(!reaches_on_disk(
            &source,
            "crates/probe-kit/src/source_probe.rs",
            "crates/server/src/tools/connect.rs"
        ));
    }

    #[test]
    fn a_test_and_a_build_script_reach_what_they_name_and_their_own_crate_is_not_the_library() {
        let (_base, source) = crate_tree();
        let probe = "crates/probe-kit/src/source_probe.rs";
        let test = "crates/probe-kit/tests/probes.rs";
        assert!(reaches_on_disk(&source, test, probe));
        assert!(reaches_on_disk(&source, "crates/server/build.rs", probe));
        assert!(
            !reaches_on_disk(&source, test, "crates/probe-kit/src/receipts.rs"),
            "`crate::` in a test is the test"
        );
    }
}
