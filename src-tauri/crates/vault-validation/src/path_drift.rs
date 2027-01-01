//! Vault-to-code path drift: a `path:` or a path-shaped `elements:` entry whose file is no longer
//! in the repository the vault describes. A drifted path is usually a move, so one that has exactly
//! one same-named file elsewhere is offered with it.

use std::collections::HashMap;
use std::path::Path;

use answer_format::collation::compare_text;
use confined_files::SourceFiles;
use serde::Serialize;
use source_scan::{IgnoredNames, is_module_extension, list_source_files};
use vault_document::{LoadedDocument, ReferenceIndex};

const ONTOLOGY_SLUG_PREFIXES: [&str; 4] = ["capabilities/", "domains/", "elements/", "documents/"];
const CODE_EXTENSIONS: [&str; 5] = [".ts", ".js", ".mjs", ".tsx", ".json"];
const SUGGESTION_WALK_FILES: usize = 4000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Drift {
    pub slug: String,
    pub kind: String,
    pub key: &'static str,
    #[serde(rename = "missingPath")]
    pub missing_path: String,
    #[serde(rename = "suggestedPath", skip_serializing_if = "Option::is_none")]
    pub suggested_path: Option<String>,
}

/// The answer's `pathDrift`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PathDrift {
    #[serde(rename = "repoRoot")]
    pub repo_root: String,
    pub checked: bool,
    #[serde(rename = "nodesScanned")]
    pub nodes_scanned: usize,
    #[serde(rename = "pathsChecked")]
    pub paths_checked: usize,
    pub drifts: Vec<Drift>,
    pub hint: String,
}

fn looks_like_path(entry: &str) -> bool {
    entry.contains('/')
        || CODE_EXTENSIONS
            .iter()
            .any(|extension| entry.ends_with(extension))
}

fn base_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

/// What is not measured when no repository is known: not looking is not zero.
pub fn path_drift_unchecked(repo_root: String) -> PathDrift {
    PathDrift {
        repo_root,
        checked: false,
        nodes_scanned: 0,
        paths_checked: 0,
        drifts: Vec::new(),
        hint: "Source paths were NOT checked. No code repository was found around this vault and no repoRoot was given, so the repository it describes is unknown \u{2014} anything measured against the process working directory would be noise, not drift. Pass repoRoot to validate_vault (or set OATLAS_REPO_ROOT) to check implementation paths.".to_string(),
    }
}

/// The answer when the repository root is not there: no path was checked, and none is drift. One
/// row for each path of the vault would read as a request to patch every path away, when the
/// one thing wrong is the root.
pub fn path_drift_root_missing(repo_root: String) -> PathDrift {
    PathDrift {
        repo_root,
        checked: false,
        nodes_scanned: 0,
        paths_checked: 0,
        drifts: Vec::new(),
        hint: "Source paths were NOT checked: the repository root does not exist. The paths in the vault are not drift; start the server in the repository or pass the folder that holds the code as repoRoot.".to_string(),
    }
}

/// Whether something is at `path`. A name the reader refuses to look at (a hidden file, a
/// credential name) is taken as present: it was not looked at, so it is not called missing.
fn is_present(source: &dyn SourceFiles, path: &str) -> bool {
    source
        .kind(Path::new(path))
        .map_or(true, |kind| kind.is_some())
}

/// The drift of `documents` against the repository `source` reads, which the answer names
/// `repo_root_label`.
pub fn path_drift(
    documents: &[LoadedDocument],
    source: &dyn SourceFiles,
    repo_root_label: &str,
) -> PathDrift {
    let nodes = ReferenceIndex::new(documents);
    let mut drifts: Vec<Drift> = Vec::new();
    let (mut nodes_scanned, mut paths_checked) = (0, 0);
    for document in documents {
        let frontmatter = document.frontmatter();
        let Some(kind) = frontmatter
            .text("kind")
            .map(answer_format::whitespace::trim)
            .filter(|kind| !kind.is_empty())
        else {
            continue;
        };
        let slug = frontmatter
            .text("slug")
            .map(answer_format::whitespace::trim)
            .filter(|slug| !slug.is_empty())
            .unwrap_or_else(|| document.slug());
        nodes_scanned += 1;
        if let Some(path) = frontmatter
            .text("path")
            .filter(|path| !answer_format::whitespace::trim(path).is_empty())
        {
            paths_checked += 1;
            if !is_present(source, answer_format::whitespace::trim(path)) {
                drifts.push(Drift {
                    slug: slug.to_string(),
                    kind: kind.to_string(),
                    key: "path",
                    missing_path: path.to_string(),
                    suggested_path: None,
                });
            }
        }
        for element in frontmatter.list("elements").unwrap_or_default() {
            if !looks_like_path(element)
                || ONTOLOGY_SLUG_PREFIXES
                    .iter()
                    .any(|prefix| element.starts_with(prefix))
                || nodes.resolves(element)
            {
                continue;
            }
            paths_checked += 1;
            if !is_present(source, element) {
                drifts.push(Drift {
                    slug: slug.to_string(),
                    kind: kind.to_string(),
                    key: "elements[]",
                    missing_path: element.clone(),
                    suggested_path: None,
                });
            }
        }
    }
    drifts.sort_by(|left, right| {
        compare_text(&left.slug, &right.slug)
            .then_with(|| compare_text(left.key, right.key))
            .then_with(|| compare_text(&left.missing_path, &right.missing_path))
    });
    let found = drifts.len();
    suggest_moves(&mut drifts, source);
    let suggested = drifts
        .iter()
        .filter(|drift| drift.suggested_path.is_some())
        .count();
    let hint = if found > 0 {
        let moved = if suggested > 0 {
            format!(
                " {suggested} have a same-named file elsewhere in the repo (see suggestedPath \u{2014} likely a move)."
            )
        } else {
            String::new()
        };
        format!(
            "{found} frontmatter path(s) point at files missing under repoRoot \u{2014} fix the .md (patch_concept) or remove the stale entry.{moved} If repoRoot is wrong, re-run validate_vault with the correct repoRoot."
        )
    } else if paths_checked > 0 {
        format!(
            "all {paths_checked} frontmatter source path(s) exist under repoRoot (no code drift)."
        )
    } else {
        "no frontmatter path:/elements: source paths to check.".to_string()
    };
    PathDrift {
        repo_root: repo_root_label.to_string(),
        checked: true,
        nodes_scanned,
        paths_checked,
        drifts,
        hint,
    }
}

/// Adds `suggestedPath` where exactly one source file shares the missing path's name, and never
/// the missing path itself. The repository is walked only when something drifted, and one with more
/// files than the walk lists gets no suggestion: a second file of that name may be among the rest.
fn suggest_moves(drifts: &mut [Drift], source: &dyn SourceFiles) {
    if drifts.is_empty() {
        return;
    }
    let mut files: Vec<std::path::PathBuf> = Vec::new();
    list_source_files(
        source,
        source.root(),
        &IgnoredNames::with_defaults(&[]),
        SUGGESTION_WALK_FILES,
        &|extension| is_module_extension(extension),
        &mut files,
    );
    if files.len() >= SUGGESTION_WALK_FILES {
        return;
    }
    let mut by_base: HashMap<String, Vec<String>> = HashMap::new();
    for file in &files {
        let Ok(relative) = file.strip_prefix(source.root()) else {
            continue;
        };
        let relative = relative
            .components()
            .map(|part| part.as_os_str().to_string_lossy())
            .collect::<Vec<_>>()
            .join("/");
        by_base
            .entry(base_name(&relative).to_string())
            .or_default()
            .push(relative);
    }
    for drift in drifts {
        if let Some([only]) = by_base
            .get(base_name(&drift.missing_path))
            .map(Vec::as_slice)
            && *only != drift.missing_path
        {
            drift.suggested_path = Some(only.clone());
        }
    }
}

#[cfg(all(test, windows))]
#[expect(
    clippy::disallowed_methods,
    reason = "a test plants the files the check reads, which the crate otherwise never writes"
)]
mod windows_tests {
    use super::*;
    use confined_files::{DiskSource, ScanRoots, VaultRoot};
    use vault_document::{DocumentCache, LoadedVault};

    /// NTFS keeps the case a name was created with and opens it by any case (Microsoft, "Naming
    /// Files, Paths, and Namespaces": "Do not assume case sensitivity"), so a node that cites
    /// `SRC/A.TS` of a file the disk holds as `src/a.ts` has not drifted.
    #[test]
    fn a_path_in_other_letters_than_the_disk_holds_is_not_drift_on_ntfs() {
        let vault = tempfile::tempdir().expect("vault");
        let repository = tempfile::tempdir().expect("repository");
        std::fs::create_dir_all(vault.path().join("capabilities")).expect("capabilities");
        std::fs::write(
            vault.path().join("capabilities/place-order.md"),
            "---\nkind: capability\ntitle: Place order\npath: SRC/A.TS\n---\nBody\n",
        )
        .expect("node");
        std::fs::create_dir_all(repository.path().join("src")).expect("src");
        std::fs::write(repository.path().join("src/a.ts"), "export const a = 1;\n").expect("a");
        let real = std::fs::canonicalize(repository.path()).expect("real");
        let root = ScanRoots::new(real.clone(), real.clone())
            .expect("roots")
            .allow(&real, "repoRoot")
            .expect("allowed");
        let source = DiskSource::new(&root, 1024 * 1024);
        let loaded = LoadedVault::load(
            &VaultRoot::open(vault.path()).expect("vault root"),
            &DocumentCache::new(),
        )
        .expect("vault");
        let drift = path_drift(loaded.documents(), &source, "repo");
        assert_eq!((drift.paths_checked, drift.drifts.len()), (1, 0));
    }
}
