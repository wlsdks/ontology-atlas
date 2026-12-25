//! A remote that is a folder on this computer.
//!
//! A push there starts a `git` in that folder, which runs the hooks of that folder: no setting of the
//! sending side reaches it. A folder of the person's own may do that. One that came along with the
//! opened repository may not, since whoever made the repository wrote its hooks.

use std::path::{Path, PathBuf};

use crate::runner::run_git;

/// Whether `url`, as Git answers it for a push, is a folder inside the repository at `repo_root`, or
/// one named from there: a repository that was received with another beside it can name it no other
/// way. `Err` when Git does not say where the repository is: a push then starts nothing.
pub(super) fn came_along(repo_root: &Path, url: &str) -> Result<bool, String> {
    let Some(folder) = folder_of(url) else {
        return Ok(false);
    };
    // On Windows `/x` lies on the drive in use and is named in full as well.
    if !folder.has_root() {
        return Ok(true);
    }
    let folder = real(&folder);
    let mut tops = vec![real(repo_root)];
    let common = ["rev-parse", "--path-format=absolute", "--git-common-dir"];
    let common = run_git(repo_root, &common)?;
    if common.success {
        // Of a linked worktree the repository itself is elsewhere.
        let common = PathBuf::from(common.stdout.trim_end_matches(['\r', '\n']));
        let top = common.parent().filter(|_| common.ends_with(".git"));
        tops.push(real(top.unwrap_or(&common)));
    }
    Ok(tops.iter().any(|top| folder.starts_with(top)))
}

/// The folder that `url` names, by Git's own rule: an address has a colon before its first slash.
fn folder_of(url: &str) -> Option<PathBuf> {
    if let Some(after) = url.strip_prefix("file://") {
        let path = after.get(after.find('/')?..)?;
        let path = decoded(path);
        // `file:///C:/x` names a drive.
        let drive = path.get(1..).filter(|rest| starts_with_a_drive(rest));
        return Some(PathBuf::from(drive.unwrap_or(&path)));
    }
    let start = url.split('/').next().unwrap_or_default();
    let is_folder = !start.contains(':') || starts_with_a_drive(url);
    is_folder.then(|| PathBuf::from(url))
}

fn starts_with_a_drive(path: &str) -> bool {
    let mut signs = path.chars();
    cfg!(windows)
        && signs.next().is_some_and(|sign| sign.is_ascii_alphabetic())
        && signs.next() == Some(':')
}

/// `path` with each `%xx` as the byte it stands for.
fn decoded(path: &str) -> String {
    let mut bytes = Vec::with_capacity(path.len());
    let mut rest = path;
    while let Some(first) = rest.bytes().next() {
        let code = rest.strip_prefix('%').and_then(|code| code.get(..2));
        let code = code.and_then(|code| u8::from_str_radix(code, 16).ok());
        bytes.push(code.unwrap_or(first));
        let taken = if code.is_some() { 3 } else { 1 };
        // Within a longer sign no slice starts, so the bytes of one are taken together.
        let next = (taken..=rest.len()).find(|at| rest.is_char_boundary(*at));
        let next = next.unwrap_or(rest.len());
        bytes.extend(rest.as_bytes().get(taken..next).unwrap_or_default());
        rest = rest.get(next..).unwrap_or_default();
    }
    String::from_utf8_lossy(&bytes).into_owned()
}

/// `path` without links, as far as it stands: Git also finds `x.git` under the name `x`.
fn real(path: &Path) -> PathBuf {
    let stands = path.ancestors().find_map(|above| {
        let real = confined_files::verbatim::canonicalize(above).ok()?;
        Some(real.join(path.strip_prefix(above).ok()?))
    });
    stands.unwrap_or_else(|| path.to_path_buf())
}
