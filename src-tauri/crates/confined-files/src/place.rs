//! Whether two paths lead to one place, also where nothing is yet.

use std::fs::File;
use std::io::Read;
use std::path::{Component, Path, PathBuf, absolute};

use icu_normalizer::ComposingNormalizerBorrowed;

use crate::literal_path::literal_path;
use crate::real_path;

#[cfg(test)]
mod tests;

/// A `.git` file and a `commondir` hold one path.
const POINTER_LIMIT: u64 = 64 * 1024;

/// A place on the disk, known by every folder that holds it and the names from there. So it stays the
/// same place when its file is made, replaced or renamed over, and under each real path macOS gives it.
///
/// It may take two places for one, never one for two: names that differ in case alone are one name,
/// and a place none of whose folders can be asked for is every place. A link to nothing is a name.
#[derive(Debug, Clone)]
pub struct Place(Vec<Reached>);

#[derive(Debug, Clone, PartialEq, Eq)]
struct Reached {
    from: Identity,
    /// Folded, from there to the place.
    names: String,
}

impl Place {
    pub fn of(path: &Path) -> Self {
        let whole = with_its_folders_resolved(path);
        let mut reached = Vec::new();
        let mut names = String::new();
        for above in whole.ancestors() {
            if let Some(from) = identity(above) {
                let names = names.clone();
                reached.push(Reached { from, names });
            }
            if let Some(name) = above.file_name() {
                names = format!("/{}{names}", folded(&name.to_string_lossy()));
            }
        }
        Self(reached)
    }

    /// Of what every worktree of a repository shares, by any folder in one of them.
    pub fn of_repository(folder: &Path) -> Self {
        Self::of(&repository_folder(folder))
    }

    pub fn is_same(&self, other: &Self) -> bool {
        let is_unknown = self.0.is_empty() || other.0.is_empty();
        is_unknown || self.0.iter().any(|reached| other.0.contains(reached))
    }
}

/// The real path of what every worktree of a repository shares, by any folder in one of them; of
/// `folder` itself where no repository holds it.
pub fn repository_folder(folder: &Path) -> PathBuf {
    let real = with_its_folders_resolved(folder);
    shared_by_worktrees(&real, &|_| true).unwrap_or(real)
}

fn shared_by_worktrees(real: &Path, may_look_at: &dyn Fn(&Path) -> bool) -> Option<PathBuf> {
    let found = real
        .ancestors()
        .find_map(|above| shared_git_folder(above, may_look_at).transpose())?;
    // A repository that leads where nobody may look is still the one that holds the folder.
    let shared = found.ok()?;
    Some(with_its_folders_resolved(&shared))
}

/// Whether one repository holds both folders, in any of its worktrees. `false` also where that cannot be
/// told: one of them is not there, no repository holds it, or its `.git` leads where `may_look_at` refuses
/// to look. A repository writes that itself, and it may name another computer.
pub fn is_one_repository(folder: &Path, other: &Path, may_look_at: impl Fn(&Path) -> bool) -> bool {
    let shared = |folder: &Path| shared_by_worktrees(&real_path(folder).ok()?, &may_look_at);
    shared(folder).is_some_and(|one| shared(other) == Some(one))
}

#[cfg(unix)]
type Identity = (u64, u64);
/// Windows gives a folder one real path.
#[cfg(not(unix))]
type Identity = String;

#[cfg(unix)]
fn identity(path: &Path) -> Option<Identity> {
    use std::os::unix::fs::MetadataExt;
    let metadata = std::fs::metadata(path).ok()?;
    Some((metadata.dev(), metadata.ino()))
}

#[cfg(not(unix))]
fn identity(path: &Path) -> Option<Identity> {
    std::fs::metadata(literal_path(path)).ok()?;
    Some(folded(
        &crate::literal_path::plain_path(path).to_string_lossy(),
    ))
}

/// The real path of the nearest folder that is there, and the names after it.
fn with_its_folders_resolved(path: &Path) -> PathBuf {
    let path = absolute(path).unwrap_or_else(|_| path.to_path_buf());
    let found = path
        .ancestors()
        .find_map(|above| Some((above, real_path(above).ok()?)));
    let Some((above, mut whole)) = found else {
        return path;
    };
    for part in path
        .strip_prefix(above)
        .into_iter()
        .flat_map(Path::components)
    {
        match part {
            Component::Normal(name) => whole.push(name),
            Component::ParentDir => {
                whole.pop();
            }
            _ => {}
        }
    }
    whole
}

/// One spelling for the letters a disk may take for one another.
fn folded(name: &str) -> String {
    let nfc = ComposingNormalizerBorrowed::new_nfc();
    let one_case = nfc.normalize(name).to_uppercase().to_lowercase();
    nfc.normalize(&one_case).into_owned()
}

/// It leads where `may_look_at` refuses to look.
struct NotLookedAt;

/// `None` where `folder` is not the top of a worktree.
fn shared_git_folder(
    folder: &Path,
    may_look_at: &dyn Fn(&Path) -> bool,
) -> Result<Option<PathBuf>, NotLookedAt> {
    let looked_at = |path: PathBuf| may_look_at(&path).then_some(path).ok_or(NotLookedAt);
    let entry = looked_at(folder.join(".git"))?;
    let Ok(kind) = std::fs::metadata(literal_path(&entry)) else {
        return Ok(None);
    };
    if kind.is_dir() {
        for held in ["objects", "refs"] {
            looked_at(entry.join(held))?;
        }
        return Ok(is_git_folder(&entry).then_some(entry));
    }
    let Some(own) = pointed_path(&entry, "gitdir:") else {
        return Ok(None);
    };
    let own = looked_at(folder.join(own))?;
    Ok(Some(
        match pointed_path(&looked_at(own.join("commondir"))?, "") {
            Some(shared) => looked_at(own.join(shared))?,
            None => own,
        },
    ))
}

/// As Git tells one: it walks past a folder of that name that is none.
fn is_git_folder(folder: &Path) -> bool {
    let is_there = |name: &str| std::fs::symlink_metadata(literal_path(&folder.join(name)));
    is_there("HEAD").is_ok()
        && ["objects", "refs"].iter().all(|name| {
            std::fs::metadata(literal_path(&folder.join(name))).is_ok_and(|it| it.is_dir())
        })
}

/// The path a one-line file holds after `prefix`.
fn pointed_path(file: &Path, prefix: &str) -> Option<PathBuf> {
    let file = literal_path(file);
    // Opening a pipe would wait for its writer.
    std::fs::metadata(&file)
        .ok()
        .filter(std::fs::Metadata::is_file)?;
    let mut text = String::new();
    let opened = File::open(&file).ok()?;
    opened.take(POINTER_LIMIT).read_to_string(&mut text).ok()?;
    let path = text.strip_prefix(prefix)?.trim_start_matches(' ');
    Some(path.trim_end_matches(['\n', '\r']).into())
}
