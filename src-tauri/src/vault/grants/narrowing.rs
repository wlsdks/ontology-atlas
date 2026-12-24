//! What taking a folder off the app's list changes in the recorded roots. A person picks a project and
//! the app opens and lists the map inside it, so the root to take out is often above the folder.

use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};

use ::confined_files::{is_within, real_path};

use super::comparable;

/// Links followed for one path, so a ring of them ends.
const LINKS_FOLLOWED: usize = 40;

#[derive(Debug, Default)]
pub(crate) struct Narrowing {
    pub(super) taken: Vec<PathBuf>,
    /// The folders still listed that only a root of `taken` granted. Each is inside one, so nothing
    /// the page names widens a grant.
    pub(super) added: Vec<PathBuf>,
}

impl Narrowing {
    pub(super) fn apply(&self, roots: &mut HashSet<PathBuf>) {
        roots.retain(|root| !self.taken.contains(root));
        roots.extend(self.added.iter().cloned());
    }
}

/// Whether a root of `roots` grants `path`.
pub(super) fn covers<'a>(roots: impl IntoIterator<Item = &'a Path>, path: &Path) -> bool {
    roots.into_iter().any(|root| is_within(root, path))
}

/// Takes every root above `removed` or at it out of `roots`, but one the person still lists.
pub(super) fn narrowing<'a>(
    roots: impl IntoIterator<Item = &'a Path>,
    removed: &Path,
    staying: &[PathBuf],
) -> Narrowing {
    let is_same = |one: &Path, other: &Path| comparable(one) == comparable(other);
    let staying: Vec<&PathBuf> = staying
        .iter()
        .filter(|root| !is_same(root, removed))
        .collect();
    let (taken, left): (Vec<&Path>, Vec<&Path>) = roots.into_iter().partition(|root| {
        is_within(root, removed) && !staying.iter().any(|listed| is_same(listed, root))
    });
    let added = staying
        .into_iter()
        .filter(|root| covers(taken.iter().copied(), root) && !covers(left.iter().copied(), root))
        .map(|root| comparable(root).to_path_buf())
        .collect();
    Narrowing {
        taken: taken.into_iter().map(Path::to_path_buf).collect(),
        added,
    }
}

/// `path` as the disk tells it now: its real place, or, for one that is not there, every link still
/// on it followed. A folder picked through a link is recorded at its real place, and the link stays
/// when the drive it names is detached.
pub(crate) fn place_of(path: &Path) -> PathBuf {
    real_path(path).unwrap_or_else(|_| {
        let mut left = LINKS_FOLLOWED;
        comparable(&followed(PathBuf::new(), path, &mut left)).to_path_buf()
    })
}

fn followed(mut place: PathBuf, path: &Path, left: &mut usize) -> PathBuf {
    for part in path.components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir => {
                place.pop();
            }
            Component::Prefix(_) | Component::RootDir | Component::Normal(_) => {
                place.push(part);
                if *left > 0
                    && let Ok(target) = fs::read_link(&place)
                {
                    *left -= 1;
                    place.pop();
                    place = followed(place, &target, left);
                }
            }
        }
    }
    place
}

/// Whether the list a newer Atlas wrote at `store` grants `path`, as far as this build can tell: any
/// text in it that is a path counts as a root. A list without one cannot be judged, and answers yes.
pub(super) fn newer_list_may_grant(store: &Path, path: &Path) -> bool {
    let Some(list) = fs::read(store)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
    else {
        return true;
    };
    let mut roots = Vec::new();
    collect_paths(&list, &mut roots);
    roots.is_empty() || covers(roots, path)
}

fn collect_paths<'a>(value: &'a serde_json::Value, found: &mut Vec<&'a Path>) {
    match value {
        serde_json::Value::String(text) => found.extend(a_path(text)),
        serde_json::Value::Array(items) => {
            for item in items {
                collect_paths(item, found);
            }
        }
        serde_json::Value::Object(fields) => {
            for (name, item) in fields {
                found.extend(a_path(name));
                collect_paths(item, found);
            }
        }
        _ => {}
    }
}

fn a_path(text: &str) -> Option<&Path> {
    Some(Path::new(text)).filter(|path| path.has_root())
}
