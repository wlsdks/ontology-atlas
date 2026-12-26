use atlas_contract::Count;
use confined_files::hex_digest;

use crate::evidence::{GrayAreaWitness, LineRange};
use crate::stop::GrayAreaStop as Stop;

use granted_vault::{GrantedSource, GrantedVault};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};

pub(crate) fn digest(bytes: &[u8]) -> String {
    format!("sha256:{}", hex_digest(&Sha256::digest(bytes)))
}

pub(crate) fn vault_digest(vault: &GrantedVault) -> Result<String, Stop> {
    let mut files = Vec::new();
    collect_markdown(vault, vault, 0, &mut files)?;
    files.sort();
    if files.len() > 500 {
        return Err(Stop::VaultLimit);
    }
    let mut hash = Sha256::new();
    let mut total = 0;
    for path in files {
        let text = note_text(vault, &path)?;
        total += text.len();
        if total > 8 * 1024 * 1024 {
            return Err(Stop::VaultLimit);
        }
        hash.update(path.to_string_lossy().as_bytes());
        hash.update([0]);
        hash.update(text.as_bytes());
        hash.update([0]);
    }
    if let Some(head) = head_commit(vault)? {
        hash.update(head);
    }
    Ok(format!("sha256:{}", hex_digest(&hash.finalize())))
}

/// The commit the repository around `folder` stands at, `None` outside Git.
fn head_commit(folder: &Path) -> Result<Option<Vec<u8>>, Stop> {
    let unread = |_| Stop::GitUnavailable;
    let Some(root) = git_calls::repo::find_repo_root(folder).map_err(unread)? else {
        return Ok(None);
    };
    git_calls::source_run::run_source_git(&root, &["rev-parse", "HEAD"])
        .map(Some)
        .map_err(unread)
}

/// One note of the vault. One gone since it was listed changed under the check.
pub(super) fn note_text(vault: &GrantedVault, path: &Path) -> Result<String, Stop> {
    vault.read_text(path).map_err(|code| match code.as_str() {
        "source_unavailable" => Stop::ChangedDuringRead,
        "unsupported_platform" => Stop::UnsupportedPlatform,
        _ => Stop::VaultUnavailable,
    })
}
pub(super) fn collect_markdown(
    root: &Path,
    dir: &Path,
    depth: usize,
    out: &mut Vec<PathBuf>,
) -> Result<(), Stop> {
    if depth > 12 || out.len() > 500 {
        return Err(Stop::VaultLimit);
    }
    for item in fs::read_dir(dir).map_err(|_| Stop::VaultUnavailable)? {
        let item = item.map_err(|_| Stop::VaultUnavailable)?;
        let name = item.file_name();
        let name = name.to_string_lossy();
        // The vault walk's own skips, and the raw sources no note is.
        if confined_files::vault_walk_skips_folder(&name)
            || name == confined_files::VAULT_SOURCES_DIR
        {
            continue;
        }
        let kind = item.file_type().map_err(|_| Stop::VaultUnavailable)?;
        if kind.is_symlink() {
            return Err(Stop::VaultLink);
        }
        if kind.is_dir() {
            collect_markdown(root, &item.path(), depth + 1, out)?;
        } else if name.ends_with(".md") {
            out.push(
                item.path()
                    .strip_prefix(root)
                    .map_err(|_| Stop::VaultUnavailable)?
                    .to_path_buf(),
            );
        }
    }
    Ok(())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SnapshotEntry {
    pub path: String,
    pub kind: String,
    pub size: u64,
    pub identity: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<String>>,
}
#[derive(Clone, Copy)]
#[cfg_attr(not(unix), derive(Default))]
struct SourceLimits {
    #[cfg(unix)]
    entries: usize,
    #[cfg(unix)]
    depth: usize,
    #[cfg(unix)]
    file_bytes: u64,
    #[cfg(unix)]
    text_bytes: usize,
    #[cfg(unix)]
    capture_text: bool,
}
#[cfg(unix)]
impl Default for SourceLimits {
    fn default() -> Self {
        Self {
            #[cfg(unix)]
            entries: 12000,
            #[cfg(unix)]
            depth: 12,
            #[cfg(unix)]
            file_bytes: 512 * 1024,
            #[cfg(unix)]
            text_bytes: 32 * 1024 * 1024,
            #[cfg(unix)]
            capture_text: true,
        }
    }
}
pub(crate) struct SourceObservation {
    pub fingerprint: String,
    pub files: Vec<String>,
    pub limited: bool,
    pub ignored_names: Vec<String>,
    pub entries: Vec<SnapshotEntry>,
    #[cfg(unix)]
    pub excluded: Vec<String>,
    #[cfg(unix)]
    text_bytes: usize,
    #[cfg(unix)]
    scanned_entries: usize,
    #[cfg(unix)]
    code_roots: Vec<String>,
    #[cfg(unix)]
    excluded_roots: Vec<PathBuf>,
    #[cfg(unix)]
    limits: SourceLimits,
}
impl SourceObservation {
    pub(crate) fn empty() -> Self {
        Self {
            fingerprint: String::new(),
            files: Vec::new(),
            limited: false,
            ignored_names: vec!["target".into()],
            entries: Vec::new(),
            #[cfg(unix)]
            excluded: Vec::new(),
            #[cfg(unix)]
            text_bytes: 0,
            #[cfg(unix)]
            scanned_entries: 0,
            #[cfg(unix)]
            code_roots: Vec::new(),
            #[cfg(unix)]
            excluded_roots: Vec::new(),
            #[cfg(unix)]
            limits: SourceLimits::default(),
        }
    }
}
#[cfg(all(test, unix))]
pub(crate) fn observe_source(root: &Path) -> Result<SourceObservation, Stop> {
    observe_scoped_source(root, &[".".into()])
}
pub(crate) fn observe_scoped_source(
    root: &Path,
    code_roots: &[String],
) -> Result<SourceObservation, Stop> {
    observe_with_exclusions(root, code_roots, Vec::new(), true, SourceLimits::default())
}
#[cfg(not(unix))]
fn observe_with_exclusions(
    _: &Path,
    _: &[String],
    _: Vec<PathBuf>,
    _: bool,
    _: SourceLimits,
) -> Result<SourceObservation, Stop> {
    Err(Stop::UnsupportedPlatform)
}
#[cfg(unix)]
fn observe_with_exclusions(
    root: &Path,
    code_roots: &[String],
    excluded_roots: Vec<PathBuf>,
    include_git_revision: bool,
    limits: SourceLimits,
) -> Result<SourceObservation, Stop> {
    let mut result = SourceObservation {
        fingerprint: String::new(),
        files: Vec::new(),
        limited: false,
        ignored_names: vec!["target".into()],
        entries: Vec::new(),
        excluded: Vec::new(),
        text_bytes: 0,
        scanned_entries: 0,
        code_roots: code_roots.to_vec(),
        excluded_roots,
        limits,
    };
    let handle = confined_files::folder_entries::open_absolute_directory_no_follow(root)
        .map_err(|_| Stop::SourceUnavailable)?;
    capture_directory(&handle, Path::new(""), 0, &mut result)?;
    result.entries.sort_by(|a, b| a.path.cmp(&b.path));
    result.files.sort();
    result.excluded.sort();
    result.ignored_names.sort();
    result.ignored_names.dedup();
    let mut hash = Sha256::new();
    hash.update(serde_json::to_vec(code_roots).map_err(|_| Stop::SourceUnavailable)?);
    for entry in &result.entries {
        hash.update(serde_json::to_vec(entry).map_err(|_| Stop::SourceUnavailable)?);
        hash.update([0]);
    }
    if include_git_revision && let Some(head) = head_commit(root)? {
        hash.update(head);
    }
    hash.update(serde_json::to_vec(&result.excluded).map_err(|_| Stop::SourceUnavailable)?);
    hash.update([u8::from(result.limited)]);
    hash.update(serde_json::to_vec(&result.ignored_names).map_err(|_| Stop::SourceUnavailable)?);
    result.fingerprint = format!("sha256:{}", hex_digest(&hash.finalize()));
    Ok(result)
}
#[cfg(unix)]
fn text_input(path: &Path, code_roots: &[String]) -> bool {
    let file = path.to_string_lossy();
    (matches!(
        path.extension().and_then(|x| x.to_str()),
        Some("ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" | "mts" | "cts" | "py" | "rs" | "go")
    ) && code_roots
        .iter()
        .any(|root| root == "." || file == *root || file.starts_with(&format!("{root}/"))))
        || path
            .file_name()
            .and_then(|x| x.to_str())
            .is_some_and(|name| {
                source_scan::is_script_config_name(name)
                    || matches!(
                        name,
                        "package.json" | "pnpm-workspace.yaml" | "Cargo.toml" | "go.mod"
                    )
            })
}
/// The names of one folder the snapshot keeps, in listing order. A listing that fails part
/// way fails the snapshot: a scope cut short would be fingerprinted as if it were whole.
#[cfg(unix)]
fn admitted_names(
    listing: impl Iterator<Item = std::io::Result<std::ffi::CString>>,
    relative: &Path,
    result: &mut SourceObservation,
) -> Result<Vec<String>, Stop> {
    let mut names = Vec::new();
    for raw in listing {
        let raw = raw.map_err(|_| Stop::SourceUnavailable)?;
        let Ok(name) = raw.to_str() else {
            return Err(Stop::SourceFilenameUnsupported);
        };
        if !result.limits.capture_text {
            if result.scanned_entries >= result.limits.entries {
                result.limited = true;
                break;
            }
            result.scanned_entries += 1;
        }
        if result
            .excluded_roots
            .iter()
            .any(|excluded| relative.join(name).starts_with(excluded))
        {
            result
                .excluded
                .push(relative.join(name).to_string_lossy().into_owned());
            continue;
        }
        if name.starts_with('.')
            || matches!(
                name,
                "node_modules"
                    | "out"
                    | "dist"
                    | "build"
                    | "target"
                    | "coverage"
                    | "__pycache__"
                    | "venv"
            )
        {
            result
                .excluded
                .push(relative.join(name).to_string_lossy().into_owned());
            continue;
        }
        if !safe_source_path(Path::new(name)) {
            result.ignored_names.push(name.into());
            result
                .excluded
                .push(relative.join(name).to_string_lossy().into_owned());
            continue;
        }
        names.push(name.to_string());
        if names.len() > result.limits.entries {
            result.limited = true;
            break;
        }
    }
    Ok(names)
}
#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
#[cfg(unix)]
fn capture_directory(
    handle: &fs::File,
    relative: &Path,
    depth: usize,
    result: &mut SourceObservation,
) -> Result<(), Stop> {
    use std::io::Read;
    use std::os::unix::fs::MetadataExt;
    if depth > result.limits.depth || result.entries.len() >= result.limits.entries {
        result.limited = true;
        return Ok(());
    }
    let meta = handle.metadata().map_err(|_| Stop::SourceUnavailable)?;
    let listing = confined_files::directory_handles::entry_names(handle)
        .map_err(|_| Stop::SourceUnavailable)?;
    let mut names = admitted_names(listing, relative, result)?;
    names.sort();
    result.entries.push(SnapshotEntry {
        path: if relative.as_os_str().is_empty() {
            ".".into()
        } else {
            relative.to_string_lossy().into_owned()
        },
        kind: "directory".into(),
        size: 0,
        identity: format!("{}:{}", meta.dev(), meta.ino()),
        text: None,
        children: Some(names.clone()),
    });
    for name in names {
        if result.entries.len() >= result.limits.entries {
            result.limited = true;
            break;
        }
        let name_c =
            std::ffi::CString::new(name.as_bytes()).map_err(|_| Stop::SourceUnavailable)?;
        let info = confined_files::directory_handles::entry_facts_at(handle, name_c.as_c_str())
            .map_err(|_| Stop::SourceChangedDuringRead)?;
        let kind = match info.kind {
            rustix::fs::FileType::Directory => "directory",
            rustix::fs::FileType::RegularFile => "file",
            rustix::fs::FileType::Symlink => "symlink",
            _ => "other",
        };
        let path = relative.join(&name);
        if kind == "file" && result.limits.capture_text && !text_input(&path, &result.code_roots) {
            result.files.push(path.to_string_lossy().into_owned());
            result.entries.push(SnapshotEntry {
                path: path.to_string_lossy().into_owned(),
                kind: kind.into(),
                size: info.size,
                identity: format!("{}:{}", info.device, info.inode),
                text: None,
                children: None,
            });
            continue;
        }
        if kind == "directory" || kind == "file" {
            use confined_files::directory_handles::{FolderOpening, open_file_at, open_folder_at};
            let file = if kind == "directory" {
                open_folder_at(handle, name_c.as_c_str(), FolderOpening::Listable)
            } else {
                open_file_at(handle, name_c.as_c_str())
            }
            .map_err(|_| Stop::SourceChangedDuringRead)?;
            let opened = file.metadata().map_err(|_| Stop::SourceUnavailable)?;
            if opened.dev() != info.device || opened.ino() != info.inode {
                return Err(Stop::SourceChangedDuringRead);
            }
            if kind == "directory" {
                capture_directory(&file, &path, depth + 1, result)?;
                continue;
            }
            let mut text = None;
            if result.limits.capture_text && text_input(&path, &result.code_roots) {
                if opened.len() > result.limits.file_bytes
                    || result.text_bytes as u64 + opened.len() > result.limits.text_bytes as u64
                {
                    result.limited = true;
                } else {
                    let mut bytes = Vec::new();
                    (&file)
                        .take(result.limits.file_bytes + 1)
                        .read_to_end(&mut bytes)
                        .map_err(|_| Stop::SourceUnavailable)?;
                    let after = file.metadata().map_err(|_| Stop::SourceUnavailable)?;
                    if bytes.len() as u64 != opened.len()
                        || after.len() != opened.len()
                        || after.mtime() != opened.mtime()
                        || after.mtime_nsec() != opened.mtime_nsec()
                        || after.ctime() != opened.ctime()
                        || after.ctime_nsec() != opened.ctime_nsec()
                    {
                        return Err(Stop::SourceChangedDuringRead);
                    }
                    result.text_bytes += bytes.len();
                    if !bytes.contains(&0) {
                        text = String::from_utf8(bytes).ok();
                    }
                }
            }
            result.files.push(path.to_string_lossy().into_owned());
            result.entries.push(SnapshotEntry {
                path: path.to_string_lossy().into_owned(),
                kind: kind.into(),
                size: opened.len(),
                identity: if result.limits.capture_text {
                    format!("{}:{}", opened.dev(), opened.ino())
                } else {
                    format!(
                        "{}:{}:{}:{}:{}:{}",
                        opened.dev(),
                        opened.ino(),
                        opened.mtime(),
                        opened.mtime_nsec(),
                        opened.ctime(),
                        opened.ctime_nsec()
                    )
                },
                text,
                children: None,
            });
        } else {
            result.entries.push(SnapshotEntry {
                path: path.to_string_lossy().into_owned(),
                kind: kind.into(),
                size: info.size,
                identity: format!("{}:{}", info.device, info.inode),
                text: None,
                children: None,
            });
        }
    }
    Ok(())
}
/// The first lines of one code file, or why none are shown.
pub(crate) fn source_witness(
    root: &GrantedSource,
    source: &SourceObservation,
    path: &str,
) -> GrayAreaWitness {
    let refused = |reason| GrayAreaWitness::Refused {
        path: path.into(),
        reason,
    };
    if !excerpt_source_path(Path::new(path)) {
        return refused("source_path_refused");
    }
    let entry = source.entries.iter().find(|e| e.path == *path);
    if !entry.is_some_and(|e| e.kind == "file" && e.size <= 256 * 1024) {
        return refused("source_file_unavailable");
    }
    let captured = entry
        .and_then(|e| e.text.clone())
        .or_else(|| root.read_text(Path::new(path)).ok());
    let Some(text) = captured else {
        return refused("source_bytes_unavailable");
    };
    if text.as_bytes().contains(&0) {
        return refused("binary_source");
    }
    if text.is_empty() || text.len() > 256 * 1024 {
        return refused("source_file_limit");
    }
    let lines: Vec<_> = text.lines().collect();
    let end = lines.len().min(80);
    let excerpt = lines.get(..end).unwrap_or_default().join("\n");
    if excerpt.len() > 8 * 1024 {
        return refused("source_range_limit");
    }
    GrayAreaWitness::Read {
        path: path.into(),
        text: excerpt,
        actual_range: LineRange {
            start_line: Count::of(1),
            end_line: Count::of(end as u64),
        },
        full_file_sha256: sha256_of(&text),
        citation: format!("{path}:1-{end}"),
        is_whole_file: lines.len() <= 80,
    }
}

/// The digest of a file's text as the hexadecimal digits alone.
pub(crate) fn sha256_of(text: &str) -> String {
    hex_digest(&Sha256::digest(text.as_bytes()))
}
pub(crate) fn safe_source_path(path: &Path) -> bool {
    let Some(literal) = path.to_str() else {
        return false;
    };
    if literal.chars().count() > 1024
        || literal
            .chars()
            .any(|c| c.is_control() || matches!(c, '\\' | ':' | '#'))
    {
        return false;
    }
    literal.split('/').all(|name| {
        if name.is_empty()
            || name.starts_with('.')
            || matches!(
                name,
                "node_modules"
                    | "out"
                    | "dist"
                    | "build"
                    | "target"
                    | "coverage"
                    | "__pycache__"
                    | "venv"
            )
        {
            return false;
        }
        let part = Path::new(name);
        let stem = part
            .file_stem()
            .and_then(|x| x.to_str())
            .unwrap_or("")
            .to_lowercase();
        !matches!(
            stem.as_str(),
            "credential"
                | "credentials"
                | "secret"
                | "secrets"
                | "private-key"
                | "private_key"
                | "privatekey"
                | "id_rsa"
                | "id_ed25519"
        ) && !matches!(
            part.extension()
                .and_then(|x| x.to_str())
                .unwrap_or("")
                .to_ascii_lowercase()
                .as_str(),
            "pem" | "key" | "p12" | "pfx" | "jks" | "keystore"
        )
    })
}
pub(crate) fn excerpt_source_path(path: &Path) -> bool {
    safe_source_path(path)
        && (matches!(
            path.extension()
                .and_then(|x| x.to_str())
                .unwrap_or("")
                .to_ascii_lowercase()
                .as_str(),
            "c" | "cc"
                | "cpp"
                | "cs"
                | "css"
                | "go"
                | "h"
                | "hpp"
                | "html"
                | "java"
                | "js"
                | "jsx"
                | "kt"
                | "kts"
                | "mjs"
                | "mts"
                | "php"
                | "py"
                | "rb"
                | "rs"
                | "scss"
                | "sh"
                | "swift"
                | "ts"
                | "tsx"
                | "vue"
                | "zig"
                | "markdown"
                | "md"
                | "rst"
                | "txt"
        ) || matches!(
            path.file_name().and_then(|x| x.to_str()),
            Some(
                "Cargo.toml"
                    | "Gemfile"
                    | "go.mod"
                    | "package.json"
                    | "pyproject.toml"
                    | "requirements.txt"
                    | "setup.cfg"
                    | "setup.py"
            )
        ))
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn full_body_digest_changes_even_when_graph_shape_and_text_length_do_not() {
        assert_ne!(
            digest(b"## Uncertainty\nnot read"),
            digest(b"## Uncertainty\nnow read")
        );
    }
    /// A listing that fails after some names were read must not pass as a short folder.
    #[cfg(unix)]
    #[test]
    fn a_listing_that_fails_part_way_fails_the_snapshot_instead_of_truncating_it() {
        let listing = vec![
            Ok(std::ffi::CString::new("first.ts").unwrap()),
            Err(std::io::Error::from_raw_os_error(libc::EIO)),
            Ok(std::ffi::CString::new("second.ts").unwrap()),
        ];
        let mut result = SourceObservation::empty();
        assert_eq!(
            admitted_names(listing.into_iter(), Path::new(""), &mut result),
            Err(Stop::SourceUnavailable)
        );
        let whole = vec![
            Ok(std::ffi::CString::new("first.ts").unwrap()),
            Ok(std::ffi::CString::new("second.ts").unwrap()),
        ];
        assert_eq!(
            admitted_names(whole.into_iter(), Path::new(""), &mut result).unwrap(),
            ["first.ts", "second.ts"]
        );
    }
}
