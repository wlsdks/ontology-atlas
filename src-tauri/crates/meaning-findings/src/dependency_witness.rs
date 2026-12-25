//! A declared dependency its citing file never mentions. A missing import is not proof of
//! independence (a record, an event or a configuration needs none), so the finding asks for the
//! witness and does not ask for removal.
//!
//! The witness is the citing node's own file, or any repository file the edge's `relation_notes`
//! names (an edge across a boundary is witnessed by the bridge, not by either end). Three
//! spellings count: the target's path verbatim; its extensionless name as one word of an import
//! specifier; and, from a Rust file, a literal `include_str!`/`#[path]` that resolves to the target
//! or, to a Rust target, a path into the target's crate that walks to its module or names an item
//! it makes public (`rust_reach.rs`), because a Rust caller imports what a crate re-exports and
//! never writes the file's name. Silent whenever an input would be a
//! guess: no `path:` on either end, a path outside the repository, a source that cannot be read.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};

use answer_format::whitespace::{is_whitespace, trim};
use confined_files::{EntryKind, Refusal, SourceFiles, SourceReadError};
use vault_document::frontmatter::{Frontmatter, Scalar};
use vault_document::{LoadedDocument, files_told_from};

use crate::finding::Finding;
use crate::module_specifiers::module_specifiers;
use crate::repository_path::{RepositoryPath, inside_repository};
use crate::rust_reach::{RustReachCache, includes, reaches};

const DEPENDENCY_KEYS: [&str; 2] = ["dependencies", "depends_on"];
const MODULE_ROOT_NAMES: [&str; 3] = ["mod", "index", "__init__"];
/// A file larger than this is not read for a witness; the edge is then not judged.
pub const WITNESS_TEXT_MAX_BYTES: usize = 2 * 1024 * 1024;

/// Which implementation file each node cites: by full slug first, then by the tail every author
/// types, and only when that tail names one node, because a guess here becomes an accusation about
/// the wrong file.
pub struct CitedPaths {
    by_slug: HashMap<String, String>,
    by_tail: HashMap<String, String>,
}

impl CitedPaths {
    pub fn of(documents: &[LoadedDocument]) -> Self {
        let mut by_slug = HashMap::new();
        let mut tail_counts: HashMap<&str, usize> = HashMap::new();
        for document in documents {
            let Some(path) = document
                .frontmatter()
                .text("path")
                .map(trim)
                .filter(|path| !path.is_empty())
            else {
                continue;
            };
            by_slug.insert(document.slug().to_string(), path.to_string());
            let tail = tail_of(document.slug());
            if !tail.is_empty() && tail != document.slug() {
                *tail_counts.entry(tail).or_default() += 1;
            }
        }
        let mut by_tail = HashMap::new();
        for (slug, path) in &by_slug {
            let tail = tail_of(slug);
            if !tail.is_empty() && tail != slug && tail_counts.get(tail) == Some(&1) {
                by_tail.insert(tail.to_string(), path.clone());
            }
        }
        Self { by_slug, by_tail }
    }

    pub fn of_reference(&self, reference: &str) -> Option<&str> {
        self.by_slug
            .get(reference)
            .or_else(|| self.by_tail.get(reference))
            .map(String::as_str)
    }
}

fn tail_of(slug: &str) -> &str {
    slug.rsplit('/').next().unwrap_or_default()
}

/// The names each read file brings in, and what is known of Rust crates, kept while one
/// validation runs so a file cited by many nodes is read once.
#[derive(Default)]
pub struct ImportedNames {
    by_file: HashMap<String, HashSet<String>>,
    rust: RustReachCache,
}

enum WitnessRead {
    Text {
        path: String,
        below_root: PathBuf,
        text: String,
    },
    NotRead {
        path: String,
        why: String,
    },
}

impl WitnessRead {
    fn path(&self) -> &str {
        match self {
            Self::Text { path, .. } | Self::NotRead { path, .. } => path,
        }
    }
}

fn read_witness(source: &dyn SourceFiles, place: &RepositoryPath) -> Option<WitnessRead> {
    let absolute = source.root().join(&place.below_root);
    let path = place.written.as_str();
    let read = match source.kind(&absolute) {
        Ok(Some(EntryKind::File)) => source.read_text(&absolute),
        Ok(_) => return None,
        Err(refused) => Err(refused),
    };
    match read {
        Ok(text) => Some(WitnessRead::Text {
            path: path.to_string(),
            below_root: place.below_root.clone(),
            text: text.into_owned(),
        }),
        Err(SourceReadError::Refused(refusal)) => Some(WitnessRead::NotRead {
            path: path.to_string(),
            why: if refusal == Refusal::FileOverSizeLimit {
                let mebibytes = WITNESS_TEXT_MAX_BYTES / 1024 / 1024;
                format!("is larger than {mebibytes} MiB")
            } else {
                "could not be read".to_string()
            },
        }),
        Err(SourceReadError::Absent) => None,
    }
}

fn declared_dependencies(frontmatter: &Frontmatter) -> Vec<&str> {
    let mut targets: Vec<&str> = Vec::new();
    for key in DEPENDENCY_KEYS {
        for reference in frontmatter.list(key).unwrap_or_default() {
            let reference = trim(reference);
            if !reference.is_empty() && !targets.contains(&reference) {
                targets.push(reference);
            }
        }
    }
    targets
}

/// The rationale stored for one edge, under the canonical key or its tail.
fn relation_note_text<'a>(frontmatter: &'a Frontmatter, target: &str) -> &'a str {
    let Some(notes) = frontmatter
        .get("relation_notes")
        .and_then(|value| value.as_map())
    else {
        return "";
    };
    let text_of = |scalar: &'a Scalar| match scalar {
        Scalar::Text(text) => Some(text.as_str()),
        _ => None,
    };
    if let Some(text) = notes.get(target).and_then(text_of) {
        return text;
    }
    let tail = tail_of(target);
    notes
        .iter()
        .filter_map(|(key, value)| text_of(value).map(|text| (key.as_str(), text)))
        .find(|(key, _)| *key == target || tail_of(key) == tail)
        .map_or("", |(_, text)| text)
}

fn file_stem(path: &str) -> &str {
    let name = path.rsplit('/').next().unwrap_or(path);
    match name.rfind('.') {
        Some(at) if at + 1 < name.len() => name.get(..at).unwrap_or(name),
        _ => name,
    }
}

/// The names an import of `path` carries: `src/shared/nav.ts` is `nav`; a module root answers to
/// its folder too (`src/export/mod.rs` is `use crate::export`, `pkg/__init__.py` is `import pkg`),
/// and so does any Go file, since a Go import names the folder.
fn witness_names_for(path: &str) -> Vec<String> {
    let stem = file_stem(path);
    let is_named_by_folder = MODULE_ROOT_NAMES.contains(&stem) || path.ends_with(".go");
    if !is_named_by_folder {
        return vec![stem.to_string()];
    }
    let folder = path
        .rsplit_once('/')
        .and_then(|(directory, _)| directory.rsplit('/').next())
        .unwrap_or_default();
    if folder.is_empty() || folder == "." {
        vec![stem.to_string()]
    } else {
        vec![stem.to_string(), folder.to_string()]
    }
}

/// The words of every specifier: split at `::`, at `/ \ { } ,` and spaces, and at a dot that is
/// not an extension, each with its extension taken off.
fn words_of_specifier(specifier: &str) -> Vec<String> {
    let characters: Vec<char> = specifier.chars().collect();
    let mut words = Vec::new();
    let mut word = String::new();
    let mut index = 0;
    let mut flush = |word: &mut String| {
        words.push(strip_extension(word).to_string());
        word.clear();
    };
    while let Some(&character) = characters.get(index) {
        let separator_width = if character == ':' && characters.get(index + 1) == Some(&':') {
            Some(2)
        } else if matches!(character, '/' | '\\' | '{' | '}' | ',') || is_whitespace(character) {
            let mut width = 1;
            while characters.get(index + width).is_some_and(|next| {
                matches!(next, '/' | '\\' | '{' | '}' | ',') || is_whitespace(*next)
            }) {
                width += 1;
            }
            Some(width)
        } else if character == '.' && !is_extension_tail(&characters, index + 1) {
            Some(1)
        } else {
            None
        };
        if let Some(width) = separator_width {
            flush(&mut word);
            index += width;
        } else {
            word.push(character);
            index += 1;
        }
    }
    flush(&mut word);
    words
}

/// One to ten letters and digits up to the end: what follows a dot that is a file extension.
fn is_extension_tail(characters: &[char], from: usize) -> bool {
    let rest = characters.get(from..).unwrap_or_default();
    (1..=10).contains(&rest.len()) && rest.iter().all(char::is_ascii_alphanumeric)
}

fn strip_extension(word: &str) -> &str {
    match word.rfind('.') {
        Some(at) if at + 1 < word.len() => word.get(..at).unwrap_or(word),
        _ => word,
    }
}

fn is_rust(path: &Path) -> bool {
    path.extension().is_some_and(|extension| extension == "rs")
}

fn witnesses(
    source: &dyn SourceFiles,
    read: &WitnessRead,
    target: &RepositoryPath,
    names: &[String],
    cache: &mut ImportedNames,
) -> bool {
    let WitnessRead::Text {
        path,
        below_root,
        text,
    } = read
    else {
        return false;
    };
    if text.contains(&target.written) {
        return true;
    }
    let names: Vec<&String> = names.iter().filter(|name| !name.is_empty()).collect();
    let imported = cache.by_file.entry(path.clone()).or_insert_with(|| {
        module_specifiers(text)
            .iter()
            .flat_map(|specifier| words_of_specifier(specifier))
            .collect()
    });
    if names.iter().any(|name| imported.contains(name.as_str())) {
        return true;
    }
    is_rust(below_root)
        && (includes(below_root, text, &target.below_root)
            || is_rust(&target.below_root)
                && reaches(
                    source,
                    below_root,
                    text,
                    &target.below_root,
                    &mut cache.rust,
                ))
}

fn unjudged_message(slug: &str, target: &str, unread: &[String]) -> String {
    format!(
        "\"{slug}\" declares a dependency on \"{target}\", but {}, so the edge is not judged",
        unread.join(" and ")
    )
}

fn unwitnessed_message(
    slug: &str,
    source_path: &str,
    target: &str,
    target_path: &str,
    witness_name: &str,
) -> String {
    format!(
        "\"{slug}\" depends on \"{target}\", and `{source_path}` never imports `{target_path}` (nothing there names `{witness_name}`)"
    )
}

/// One finding for each dependency of `document` that its file does not witness.
pub fn dependency_witness_findings(
    document: &LoadedDocument,
    source: &dyn SourceFiles,
    cited: &CitedPaths,
    imported: &mut ImportedNames,
) -> Vec<Finding> {
    let frontmatter = document.frontmatter();
    let Some(own_path) = frontmatter.text("path").and_then(inside_repository) else {
        return Vec::new();
    };
    let targets = declared_dependencies(frontmatter);
    if targets.is_empty() {
        return Vec::new();
    }
    let Some(own) = read_witness(source, &own_path) else {
        return Vec::new();
    };
    let mut candidates: HashMap<String, Option<usize>> = HashMap::new();
    let mut opened: Vec<WitnessRead> = vec![own];
    let mut ancestors: Vec<String> = Vec::new();
    let mut directory = own_path.written.as_str();
    while let Some((parent, _)) = directory.rsplit_once('/') {
        if parent.is_empty() || parent == "." {
            break;
        }
        ancestors.push(parent.to_string());
        directory = parent;
    }
    let mut findings = Vec::new();
    for target in targets {
        let Some(target_path) = cited.of_reference(target).and_then(inside_repository) else {
            continue;
        };
        let names = witness_names_for(&target_path.written);
        let mut reads: Vec<usize> = vec![0];
        let told = files_told_from(relation_note_text(frontmatter, target));
        let tokens: BTreeSet<&str> = told.collect();
        for token in tokens {
            let at = *candidates.entry(token.to_string()).or_insert_with(|| {
                let tries = std::iter::once(String::new()).chain(ancestors.iter().cloned());
                for base in tries {
                    let joined = if base.is_empty() {
                        token.to_string()
                    } else {
                        format!("{base}/{token}")
                    };
                    let Some(place) = inside_repository(&joined) else {
                        continue;
                    };
                    if let Some(read) = read_witness(source, &place) {
                        opened.push(read);
                        return Some(opened.len() - 1);
                    }
                }
                None
            });
            reads.extend(Some(at).flatten());
        }
        let witnessed = reads.iter().any(|at| {
            opened
                .get(*at)
                .is_some_and(|read| witnesses(source, read, &target_path, &names, imported))
        });
        if witnessed {
            continue;
        }
        let mut unread: Vec<String> = Vec::new();
        for at in &reads {
            if let Some(WitnessRead::NotRead { path, why }) = opened.get(*at) {
                let reason = format!("`{path}` {why}");
                if !unread.contains(&reason) {
                    unread.push(reason);
                }
            }
        }
        let own_path = opened.first().map_or("", WitnessRead::path);
        let (code, message) = if unread.is_empty() {
            (
                "dependency-unwitnessed",
                unwitnessed_message(
                    document.slug(),
                    own_path,
                    target,
                    &target_path.written,
                    names.first().map_or("", String::as_str),
                ),
            )
        } else {
            (
                "dependency-unjudged",
                unjudged_message(document.slug(), target, &unread),
            )
        };
        findings.push(Finding {
            code,
            slug: document.slug().to_string(),
            key: target.to_string(),
            refs: vec![target.to_string()],
            count: 1,
            message,
        });
    }
    findings
}

#[cfg(test)]
mod tests {
    use confined_files::{DiskSource, ScanRoots, VaultRoot};
    use vault_document::{DocumentCache, LoadedVault};

    use super::*;

    #[test]
    fn a_module_root_is_witnessed_by_its_folder_and_an_import_word_by_its_stem() {
        assert_eq!(witness_names_for("src/export/mod.rs"), ["mod", "export"]);
        assert_eq!(witness_names_for("src/shared/nav.ts"), ["nav"]);
        assert_eq!(
            witness_names_for("internal/order/service.go"),
            ["service", "order"]
        );
        assert_eq!(
            words_of_specifier("./order/placement.ts"),
            ["", "", "order", "placement"]
        );
        assert!(
            words_of_specifier("crate::order::{place, cancel}").contains(&"cancel".to_string())
        );
        assert_eq!(words_of_specifier("a.b.c"), ["a", "b"]);
    }

    /// The dependencies of `app/src/screen.ts` on `app/src/pay.ts` that nothing witnesses, with
    /// `why` as the note of the relation. The file that wires them is `app/wiring/w.ts`, and one
    /// outside the repository wires them too.
    fn unwitnessed(why: &str) -> Vec<&'static str> {
        unwitnessed_when(why, |_| ())
    }

    /// The same once `change` has touched the repository.
    #[expect(
        clippy::disallowed_methods,
        reason = "the test plants the repository the notes are about"
    )]
    fn unwitnessed_when(why: &str, change: impl Fn(&Path)) -> Vec<&'static str> {
        let base = tempfile::tempdir().expect("temp dir");
        let real = base.path().canonicalize().expect("real path");
        let write = |name: &str, text: &str| {
            let file = real.join(name);
            std::fs::create_dir_all(file.parent().expect("a parent")).expect("folder");
            std::fs::write(file, text).expect("write");
        };
        let wiring = "import { pay } from '../src/pay';\n";
        write("outside.ts", wiring);
        write("repository/app/src/screen.ts", "export const screen = 1;\n");
        write("repository/app/src/pay.ts", "export const pay = 1;\n");
        write("repository/app/wiring/w.ts", wiring);
        write(
            "repository/map/screen.md",
            &format!(
                "---\nkind: capability\npath: app/src/screen.ts\ndepends_on: [pay]\nrelation_notes:\n  pay: \"{why}\"\n---\n"
            ),
        );
        write(
            "repository/map/pay.md",
            "---\nkind: capability\npath: app/src/pay.ts\n---\n",
        );
        let repository = real.join("repository");
        change(&repository);
        let root = ScanRoots::new(repository.clone(), repository.clone())
            .expect("roots")
            .allow(&repository, "rootPath")
            .expect("allowed");
        let map = VaultRoot::open(&repository.join("map")).expect("map");
        let vault = LoadedVault::load(&map, &DocumentCache::new()).expect("vault");
        let cited = CitedPaths::of(vault.documents());
        let screen = vault
            .documents()
            .iter()
            .find(|document| document.slug() == "screen")
            .expect("the screen's note");
        let codes = dependency_witness_findings(
            screen,
            &DiskSource::new(&root, 1024 * 1024),
            &cited,
            &mut ImportedNames::default(),
        )
        .iter()
        .map(|finding| finding.code)
        .collect();
        // A folder a test closed is opened, or its files outlive the test.
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt as _;

            let open = std::fs::Permissions::from_mode(0o700);
            std::fs::set_permissions(real.join("repository/app/wiring"), open).expect("open");
        }
        codes
    }

    #[cfg(unix)]
    #[test]
    #[expect(
        clippy::disallowed_methods,
        reason = "the test closes a file it planted"
    )]
    fn a_file_that_cannot_be_opened_leaves_the_edge_unjudged_and_is_no_proof_against_it() {
        use std::os::unix::fs::PermissionsExt as _;

        for closed in ["app/wiring/w.ts", "app/wiring"] {
            let close = |repository: &Path| {
                let closed = repository.join(closed);
                std::fs::set_permissions(closed, std::fs::Permissions::from_mode(0o000))
                    .expect("close");
            };
            assert_eq!(
                unwitnessed_when("Wired in `app/wiring/w.ts`.", close),
                ["dependency-unjudged"],
                "{closed}"
            );
        }
    }

    #[test]
    fn a_note_may_name_the_wiring_from_the_folder_of_the_file_and_never_one_outside_the_repository()
    {
        assert_eq!(
            unwitnessed("The screen charges."),
            ["dependency-unwitnessed"]
        );
        for why in [
            "Wired by ../wiring/w.ts.",
            "Wired by `../../app/wiring/w.ts:1`",
            "Wired by app/src/../wiring/w.ts",
        ] {
            assert_eq!(unwitnessed(why), [""; 0], "{why}");
        }
        for why in ["Wired by ../../../outside.ts.", "Wired by ../outside.ts."] {
            assert_eq!(unwitnessed(why), ["dependency-unwitnessed"], "{why}");
        }
    }
}
