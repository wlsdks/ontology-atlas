//! Lists documents of the open folder and of its projects' code folders as candidates to import.
//! The walk reads file metadata alone; the only files opened are the open folder's own notes, to
//! leave out the ones that already are concepts.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::collections::HashSet;
use std::fs;
use std::path::Path;

use confined_files::{VAULT_SOURCES_DIR, VaultRoot, WalkedKind, composed_name, vault_walk_lists};
use folder_answers::picked_folder::is_a_build_file;
use vault_document::LoadedVault;
use vault_document::schema::RepeatedFixesPage;

use granted_vault::GrantedSource;

use super::discovery_rules::{
    DISCOVERY_MAX_CANDIDATES, DISCOVERY_MAX_DEPTH, DISCOVERY_MIN_FILE_BYTES,
    DISCOVERY_VAULT_OWNED_DIRS, discovery_accepts_directory, discovery_accepts_file,
    holds_a_code_roots_tests, is_a_programs_data, is_below_a_documents_folder, lower_extension,
    offered_only_from_open_folder,
};
use super::source_offer::{SourceOffer, remember_source_offer};

struct DiscoveryRoot {
    root_path: String,
    label: String,
    /// The open folder passes `sources` so imported files are not proposed again.
    skip_relative: Vec<String>,
    /// The open folder, the only root whose Markdown, HTML and program data are offered; a bound
    /// code root's are developer documentation, served pages and what its code reads.
    open_folder: bool,
}

#[derive(serde::Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct SourceCandidate {
    /// The walked folder, absolute.
    pub root_path: String,
    /// The walked folder's name on screen.
    pub root_label: String,
    pub relative_path: String,
    pub name: String,
    pub extension: String,
    #[cfg_attr(test, ts(type = "number"))]
    pub size: u64,
    #[cfg_attr(test, ts(type = "number"))]
    pub mtime: u64,
}

#[derive(Default, serde::Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct SourceDiscoveryReport {
    pub candidates: Vec<SourceCandidate>,
    /// The walk stopped at its cap: silent truncation would read as the complete list.
    pub truncated: bool,
    pub unreadable_roots: Vec<String>,
    /// The projects' code folders that were asked, by label.
    pub walked_roots: Vec<String>,
}

fn holds_a_build_file(directory: &Path) -> bool {
    fs::read_dir(directory).is_ok_and(|entries| {
        entries
            .flatten()
            .any(|entry| is_a_build_file(&entry.file_name().to_string_lossy()))
    })
}

fn walk_candidates(
    directory: &Path,
    root: &DiscoveryRoot,
    prefix: &str,
    depth: usize,
    in_a_package: bool,
    report: &mut SourceDiscoveryReport,
) {
    if depth > DISCOVERY_MAX_DEPTH || report.truncated {
        return;
    }
    let Ok(entries) = fs::read_dir(directory) else {
        return;
    };
    let in_a_package = !root.open_folder
        && !is_below_a_documents_folder(prefix)
        && (in_a_package || (depth > 0 && holds_a_build_file(directory)));
    for entry in entries.flatten() {
        if report.candidates.len() >= DISCOVERY_MAX_CANDIDATES {
            report.truncated = true;
            return;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let relative = if prefix.is_empty() {
            name.clone()
        } else {
            format!("{prefix}/{name}")
        };
        if root
            .skip_relative
            .iter()
            .any(|skip| relative == *skip || relative.starts_with(&format!("{skip}/")))
            || (root.open_folder
                && depth == 0
                && DISCOVERY_VAULT_OWNED_DIRS.contains(&name.to_ascii_lowercase().as_str()))
        {
            continue;
        }
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        // Symlinks are not followed, or a link could lead the walk outside granted roots.
        if file_type.is_symlink() {
            continue;
        }
        if file_type.is_dir() {
            if !discovery_accepts_directory(&relative)
                || (!root.open_folder && holds_a_code_roots_tests(&name))
            {
                continue;
            }
            walk_candidates(
                &entry.path(),
                root,
                &relative,
                depth + 1,
                in_a_package,
                report,
            );
        } else if file_type.is_file()
            && discovery_accepts_file(&name)
            && (root.open_folder
                || !(offered_only_from_open_folder(&name)
                    || is_a_programs_data(&relative, in_a_package)))
        {
            let Ok(metadata) = entry.metadata() else {
                continue;
            };
            if metadata.len() < DISCOVERY_MIN_FILE_BYTES {
                continue;
            }
            let mtime = metadata
                .modified()
                .ok()
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                .map_or(0, |since| {
                    u64::try_from(since.as_millis()).unwrap_or(u64::MAX)
                });
            report.candidates.push(SourceCandidate {
                root_path: root.root_path.clone(),
                root_label: root.label.clone(),
                relative_path: relative,
                name: name.clone(),
                extension: lower_extension(&name),
                size: metadata.len(),
                mtime,
            });
        }
    }
}

fn walk_roots(roots: &[DiscoveryRoot]) -> SourceDiscoveryReport {
    let mut report = SourceDiscoveryReport::default();
    for root in roots {
        // Only a granted vault or the repo a granted vault lives in; the renderer
        // supplies these from the vault root and its project-source bindings, so a
        // forged root cannot enumerate names/sizes/mtimes under an arbitrary directory.
        let Ok(canonical) = GrantedSource::named(&root.root_path) else {
            report.unreadable_roots.push(root.label.clone());
            continue;
        };
        if granted_vault::vault_root_rejection(&canonical).is_some() {
            report.unreadable_roots.push(root.label.clone());
            continue;
        }
        let start = report.candidates.len();
        walk_candidates(&canonical, root, "", 0, false, &mut report);
        for candidate in report.candidates.iter().skip(start) {
            if let Some(offer) = SourceOffer::of_file(
                canonical.join(&candidate.relative_path),
                candidate.relative_path.clone(),
            ) {
                remember_source_offer(
                    format!("{}/{}", candidate.root_path, candidate.relative_path),
                    offer,
                );
            }
        }
    }
    report
        .candidates
        .sort_by(|a, b| b.mtime.cmp(&a.mtime).then_with(|| a.name.cmp(&b.name)));
    report
}

/// The code folders the open folder's projects are bound to, each once. The label is the folder's
/// last segment, so an absolute path never reaches a screen.
fn bound_roots(vault: &Path) -> Vec<DiscoveryRoot> {
    let mut seen = HashSet::new();
    project_source::read_project_source_bindings(vault, crate::project_source::screen::is_gone)
        .bindings
        .into_iter()
        .filter(|binding| seen.insert(binding.root_path.clone()))
        .map(|binding| {
            // `Path` splits on `\\` too, so a Windows path also yields only its last folder.
            let folder = Path::new(&binding.root_path)
                .file_name()
                .map(|name| name.to_string_lossy().into_owned());
            DiscoveryRoot {
                label: folder
                    .filter(|name| !name.is_empty())
                    .unwrap_or(binding.project_slug),
                root_path: binding.root_path,
                skip_relative: Vec::new(),
                open_folder: false,
            }
        })
        .collect()
}

/// Whether the vault already reads `relative` as a concept, an architecture profile or an agent's
/// page of repeated fixes, which is no document to import, or lists no note there to ask.
fn is_read_already_or_unlisted(vault: &VaultRoot, relative: &str) -> bool {
    let Some(slug) = relative.strip_suffix(".md") else {
        return true;
    };
    vault_walk_lists(vault.path(), relative) != Some(WalkedKind::Note)
        || !matches!(
            LoadedVault::read_named(vault, slug),
            Ok(Some(note)) if note.node_kind().is_none()
                && note.frontmatter().text("architecture_schema").is_none()
                && RepeatedFixesPage::of(note.frontmatter()).is_none()
        )
}

/// What the person has not brought in yet: no name already in `sources/`, and no note that is a
/// concept. O(files in `sources/`), and at most one note read per candidate.
fn not_yet_held(vault: &VaultRoot, vault_path: &str, candidates: &mut Vec<SourceCandidate>) {
    let held = vault.raw_source_paths().paths;
    let held: HashSet<&str> = held
        .iter()
        .map(|path| path.rsplit('/').next().unwrap_or(path))
        .collect();
    candidates.retain(|candidate| {
        !held.contains(&*composed_name(&candidate.name))
            && (candidate.extension != "md"
                || candidate.root_path != vault_path
                || !is_read_already_or_unlisted(vault, &candidate.relative_path))
    });
}

/// Proposes documents and copies none. The folders walked are the granted open folder and the code
/// folders its projects are bound to; O(their files down to the walk's depth and cap).
#[tauri::command(async)]
pub fn discover_source_candidates(vault_path: String, label: String) -> SourceDiscoveryReport {
    actor_kit::blocking::in_place(|| {
        let vault = granted_vault::GrantedVault::named(&vault_path)
            .ok()
            .and_then(|root| root.open().ok());
        let Some(vault) = vault else {
            return SourceDiscoveryReport {
                unreadable_roots: vec![label],
                ..SourceDiscoveryReport::default()
            };
        };
        let mut roots = vec![DiscoveryRoot {
            root_path: vault_path.clone(),
            label,
            skip_relative: vec![VAULT_SOURCES_DIR.to_string()],
            open_folder: true,
        }];
        roots.extend(bound_roots(vault.path()));
        let mut report = walk_roots(&roots);
        not_yet_held(&vault, &vault_path, &mut report.candidates);
        report.walked_roots = roots
            .into_iter()
            .filter(|root| !root.open_folder)
            .map(|root| root.label)
            .collect();
        report
    })
}

#[cfg(test)]
mod tests;
