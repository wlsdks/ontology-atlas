//! What no Git read sends: the text of a file whose name says it holds a secret, before or after a
//! rename, and whatever a link leads to. Such a file is named, never read.

use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

use confined_files::VaultRoot;
use serde::Serialize;

use super::super::runner::run_git;
use crate::code_reader::HIDDEN;
use crate::code_reader::refusal::path_refusal;
use crate::coded_error::coded;

#[cfg(test)]
mod tests;

/// Files named in one run, so a command line stays under Windows's 32,767 characters.
const FILES_PER_RUN: usize = 128;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(in super::super) enum Withheld {
    SecretName,
    /// A link, a folder or a device where a file was expected.
    NotAFile,
}

/// A dotfile such as `.gitignore` may be shown: Git lists it, and nothing in its name says secret.
pub(in super::super) fn is_secret_name(path: &str) -> bool {
    path_refusal(path).is_some_and(|refusal| refusal != HIDDEN)
}

/// Every name in `args`' diff whose text is withheld. A file renamed from or to a secret name is
/// withheld under both, or its new name would show the old one's text.
pub(in super::super) fn withheld_names(
    repo_root: &Path,
    args: &[&str],
    pathspec: &str,
) -> Result<BTreeSet<String>, String> {
    Ok(diffed_files(repo_root, args, pathspec)?
        .into_iter()
        .filter(DiffedFile::is_withheld)
        .flat_map(|file| file.names)
        .collect())
}

/// `args`' patch without the withheld files, and their names. A diff Git refuses is empty.
pub(in super::super) fn patch_without_secrets(
    repo_root: &Path,
    args: &[&str],
    pathspec: &str,
) -> Result<(String, BTreeSet<String>), String> {
    let files = diffed_files(repo_root, args, pathspec)?;
    let (withheld, shown): (Vec<_>, Vec<_>) = files.into_iter().partition(DiffedFile::is_withheld);
    let patch = |paths: &[&str]| -> Result<String, String> {
        let mut run = args.to_vec();
        run.extend(["--patch", "-M", "--"]);
        run.extend(paths);
        let out = run_git(repo_root, &run)?;
        Ok(if out.success {
            out.stdout
        } else {
            String::new()
        })
    };
    if withheld.is_empty() {
        return Ok((patch(&[pathspec])?, BTreeSet::new()));
    }
    let mut whole = String::new();
    for files in shown.chunks(FILES_PER_RUN) {
        let paths: Vec<&str> = files
            .iter()
            .flat_map(|file| file.names.iter().map(String::as_str))
            .collect();
        whole.push_str(&patch(&paths)?);
    }
    let names = withheld.into_iter().flat_map(|file| file.names).collect();
    Ok((whole, names))
}

/// One file of a diff: its name, or its old and new name when Git reads a rename.
struct DiffedFile {
    names: Vec<String>,
}

impl DiffedFile {
    fn is_withheld(&self) -> bool {
        self.names.iter().any(|name| is_secret_name(name))
    }
}

fn diffed_files(
    repo_root: &Path,
    args: &[&str],
    pathspec: &str,
) -> Result<Vec<DiffedFile>, String> {
    let mut run = args.to_vec();
    run.extend(["--name-status", "-z", "-M", "--", pathspec]);
    let out = run_git(repo_root, &run)?;
    if !out.success {
        return Err(coded("git-command-failed", out.stderr));
    }
    let mut files = Vec::new();
    let mut tokens = out.stdout.split('\0');
    while let Some(code) = tokens.next().filter(|code| !code.is_empty()) {
        let names = if code.starts_with(['R', 'C']) { 2 } else { 1 };
        files.push(DiffedFile {
            names: tokens.by_ref().take(names).map(str::to_string).collect(),
        });
    }
    Ok(files)
}

pub(in super::super) enum FileOnDisk {
    Missing,
    /// See [`Withheld::NotAFile`].
    NotAFile,
    TooLarge,
    Unreadable,
    Read(Vec<u8>),
}

/// The file's bytes when it is a plain file of the folder that no link leads to.
pub(in super::super) fn read_without_links(
    vault_dir: &Path,
    file: &Path,
    max_bytes: u64,
) -> FileOnDisk {
    let metadata = match fs::symlink_metadata(file) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return FileOnDisk::Missing,
        Err(_) => return FileOnDisk::Unreadable,
    };
    if !metadata.is_file() {
        return FileOnDisk::NotAFile;
    }
    if metadata.len() > max_bytes {
        return FileOnDisk::TooLarge;
    }
    // A folder on the way can be a link too: the confined name is the place it really is.
    let confined = VaultRoot::open(vault_dir)
        .ok()
        .and_then(|vault| vault.confined_file(file.strip_prefix(vault_dir).ok()?));
    let Some(confined) = confined else {
        return FileOnDisk::NotAFile;
    };
    match confined.read_snapshot() {
        Ok(Some(snapshot)) => FileOnDisk::Read(snapshot.bytes),
        Ok(None) => FileOnDisk::Missing,
        Err(_) => FileOnDisk::Unreadable,
    }
}
