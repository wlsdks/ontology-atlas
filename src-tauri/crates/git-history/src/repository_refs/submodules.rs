//! The submodules, and the commit each is set to, from the index.

use super::{Asked, Submodule, refused};

/// The mode of an entry that is a commit of another repository.
const REPOSITORY: &str = "160000 ";

/// Without `.gitmodules` nobody could tell where such a repository comes from, and Git calls it none;
/// the whole index is then left unread. Takes a time linear in the files of the index.
pub(super) fn listed(git: &Asked<'_>) -> Result<Vec<Submodule>, String> {
    if !git.repo_root.join(".gitmodules").is_file() {
        return Ok(Vec::new());
    }
    let mut submodules = Vec::new();
    let mut entry = Vec::new();
    let args = ["ls-files", "--stage", "-z"];
    let is_answered = git.stream(&args, None, |printed| {
        for part in printed.split_inclusive(|byte| *byte == 0) {
            entry.extend_from_slice(part);
            // The rest of the entry comes with the next part.
            if entry.pop_if(|last| *last == 0).is_some() {
                submodules.extend(submodule(&entry));
                entry.clear();
            }
        }
    })?;
    if is_answered {
        Ok(submodules)
    } else {
        Err(refused(&args))
    }
}

/// `<mode> <hash> <stage> TAB <path>`. In a conflict stage 2 is this branch's side, and stage 0 is
/// then missing.
fn submodule(entry: &[u8]) -> Option<Submodule> {
    if !entry.starts_with(REPOSITORY.as_bytes()) {
        return None;
    }
    let entry = String::from_utf8_lossy(entry);
    let (facts, path) = entry.strip_prefix(REPOSITORY)?.split_once('\t')?;
    let (hash, stage) = facts.split_once(' ')?;
    matches!(stage, "0" | "2").then(|| Submodule {
        path: path.to_string(),
        hash: hash.to_string(),
    })
}
