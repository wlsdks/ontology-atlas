//! What no Git read sends: the text of a file whose name says it holds a secret, before or after a
//! rename, and whatever a link leads to. Such a file is named, never read.

use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

use confined_files::VaultRoot;
use serde::Serialize;

use super::super::runner::run_git;
use super::is_inside;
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

/// The names in the folder `vault_spec` whose text `args`' diff withholds. A file renamed from or
/// to a secret name is withheld under both, or its new name would show the old one's text.
pub(in super::super) fn withheld_names(
    repo_root: &Path,
    args: &[&str],
    vault_spec: &str,
) -> Result<BTreeSet<String>, String> {
    Ok(withheld_in(&diffed_files(repo_root, args)?, vault_spec))
}

pub(in super::super) fn withheld_in(files: &[DiffedFile], vault_spec: &str) -> BTreeSet<String> {
    files
        .iter()
        .filter(|file| file.is_withheld())
        .flat_map(|file| file.names_in(vault_spec))
        .map(str::to_string)
        .collect()
}

/// `args`' patch without the withheld files, and their names. A diff Git refuses is empty.
pub(in super::super) fn patch_without_secrets(
    repo_root: &Path,
    args: &[&str],
    vault_spec: &str,
) -> Result<(String, BTreeSet<String>), String> {
    let files = diffed_files(repo_root, args)?;
    let withheld = withheld_in(&files, vault_spec);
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
        return Ok((patch(&[vault_spec])?, withheld));
    }
    let mut whole = String::new();
    let shown: Vec<&DiffedFile> = files.iter().filter(|file| !file.is_withheld()).collect();
    for files in shown.chunks(FILES_PER_RUN) {
        let paths: Vec<&str> = files
            .iter()
            .flat_map(|file| file.names_in(vault_spec))
            .collect();
        if !paths.is_empty() {
            whole.push_str(&patch(&paths)?);
        }
    }
    Ok((whole, withheld))
}

/// One file of a diff: its name, or its old and new name when Git reads a rename.
pub(in super::super) struct DiffedFile {
    names: Vec<String>,
}

impl DiffedFile {
    fn is_withheld(&self) -> bool {
        self.names.iter().any(|name| is_secret_name(name))
    }

    /// Whether it lies, or lay before a move, outside the folder.
    pub(in super::super) fn is_outside(&self, vault_spec: &str) -> bool {
        !self.names.iter().all(|name| is_inside(name, vault_spec))
    }

    fn names_in(&self, vault_spec: &str) -> impl Iterator<Item = &str> {
        self.names
            .iter()
            .map(String::as_str)
            .filter(move |name| is_inside(name, vault_spec))
    }
}

/// Every file of `args`' diff in the whole repository: a diff of the folder alone reads a file moved
/// in from outside as new, and would not see the name it came from.
pub(in super::super) fn diffed_files(
    repo_root: &Path,
    args: &[&str],
) -> Result<Vec<DiffedFile>, String> {
    let mut run = args.to_vec();
    run.extend(["--name-status", "-z", "-M", "--"]);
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
