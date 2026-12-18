//! A folder held in memory instead of on disk: the app's bundled example and the faked app runtime
//! of the browser tests send their files as bytes, and nothing of them is written to the computer.
//!
//! A [`VaultRoot`](crate::VaultRoot) made by [`MemoryFolder::root`] is read through the same calls
//! as one on disk, and every rule of the vault walk ([`crate::vault_walk`]) runs once for both: the
//! walk asks a folder for its children through one question, which the disk answers by listing a
//! folder and this answers from its files. Its paths sit under [`MEMORY_ROOT`], a place no disk
//! path can be (below a device file), so a call that reached the disk with one would find nothing
//! and could create nothing.

use std::collections::{BTreeMap, HashMap};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex, PoisonError, RwLock, Weak};

use crate::stable_read::FileStamp;

/// Where every folder held in memory lives: below the null device, which is a file, so no folder
/// can be made there and no disk path is under it.
#[cfg(not(windows))]
pub const MEMORY_ROOT: &str = "/dev/null/ontology-atlas-memory";
#[cfg(windows)]
pub const MEMORY_ROOT: &str = r"\\.\NUL\ontology-atlas-memory";

/// The folders held now, by number; a folder dropped by its owner is gone from here too.
static HELD: LazyLock<Mutex<HashMap<u64, Weak<MemoryFolder>>>> = LazyLock::new(Mutex::default);
static NEXT_FOLDER: AtomicU64 = AtomicU64::new(1);

/// One file to hold: its path below the folder (`/`-separated), its modification time and its
/// bytes, or `None` to remove it.
#[derive(Debug, Clone)]
pub struct MemoryFileIn {
    pub relative: String,
    pub modified_ms: i64,
    pub bytes: Option<Vec<u8>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum MemoryFolderError {
    /// A path that is empty, absolute, or names `.`, `..` or a `\`.
    #[error("a held file's path must stay inside its folder")]
    PathOutside,
}

#[derive(Debug, Clone)]
pub(crate) struct MemoryFile {
    pub bytes: Arc<[u8]>,
    pub stamp: FileStamp,
}

/// What a path names in a held folder.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum HeldKind {
    Folder,
    File,
}

/// A child of a held folder, as a listing of it gives one.
pub(crate) struct HeldChild {
    pub name: String,
    pub kind: HeldKind,
    /// The file's, for a file.
    pub file: Option<MemoryFile>,
}

/// A folder of files held in memory. Kept while its owner holds the `Arc`; its root reads as gone
/// after that.
#[derive(Debug)]
pub struct MemoryFolder {
    number: u64,
    root: PathBuf,
    files: RwLock<BTreeMap<String, MemoryFile>>,
    /// Each write of a file is a new version of it, as a new inode is on disk.
    writes: AtomicU64,
}

/// `relative` as the key of a held file, or `None` when it would leave the folder.
fn key_of(relative: &str) -> Option<String> {
    let path = Path::new(relative);
    let is_plain = !relative.is_empty()
        && !relative.contains(['\\', '\0'])
        && path
            .components()
            .all(|part| matches!(part, Component::Normal(_)));
    is_plain.then(|| relative.trim_end_matches('/').to_string())
}

impl MemoryFolder {
    /// Holds `files` as a new folder. O(files + bytes).
    pub fn new(files: Vec<MemoryFileIn>) -> Result<Arc<Self>, MemoryFolderError> {
        let number = NEXT_FOLDER.fetch_add(1, Ordering::Relaxed);
        let folder = Arc::new(Self {
            number,
            root: Path::new(MEMORY_ROOT).join(number.to_string()),
            files: RwLock::default(),
            writes: AtomicU64::new(0),
        });
        folder.write(files)?;
        let mut held = HELD.lock().unwrap_or_else(PoisonError::into_inner);
        held.retain(|_, folder| folder.strong_count() > 0);
        held.insert(number, Arc::downgrade(&folder));
        Ok(folder)
    }

    /// The folder's root, spelled as every path below it is.
    pub fn path(&self) -> &Path {
        &self.root
    }

    /// The vault this folder is, read as one on disk is.
    pub fn root(&self) -> crate::VaultRoot {
        crate::VaultRoot::held(self.root.clone())
    }

    /// Writes or removes each file; a refused path refuses the whole batch before anything moves.
    pub fn write(&self, files: Vec<MemoryFileIn>) -> Result<(), MemoryFolderError> {
        let keyed: Vec<(String, MemoryFileIn)> = files
            .into_iter()
            .map(|file| {
                Ok((
                    key_of(&file.relative).ok_or(MemoryFolderError::PathOutside)?,
                    file,
                ))
            })
            .collect::<Result<_, _>>()?;
        let mut held = self.files.write().unwrap_or_else(PoisonError::into_inner);
        for (key, file) in keyed {
            match file.bytes {
                None => {
                    held.remove(&key);
                }
                Some(bytes) => {
                    let version = self.writes.fetch_add(1, Ordering::Relaxed);
                    let modified_ns = i128::from(file.modified_ms) * 1_000_000;
                    let stamp =
                        FileStamp::held(bytes.len() as u64, modified_ns, (self.number, version));
                    held.insert(
                        key,
                        MemoryFile {
                            bytes: bytes.into(),
                            stamp,
                        },
                    );
                }
            }
        }
        Ok(())
    }

    pub(crate) fn file(&self, relative: &str) -> Option<MemoryFile> {
        let held = self.files.read().unwrap_or_else(PoisonError::into_inner);
        held.get(relative).cloned()
    }

    /// What `relative` names: the root and any folder some file sits below are folders.
    pub(crate) fn kind_at(&self, relative: &str) -> Option<HeldKind> {
        if relative.is_empty() {
            return Some(HeldKind::Folder);
        }
        let held = self.files.read().unwrap_or_else(PoisonError::into_inner);
        if held.contains_key(relative) {
            return Some(HeldKind::File);
        }
        let below = format!("{relative}/");
        held.range(below.clone()..)
            .next()
            .filter(|(key, _)| key.starts_with(&below))
            .map(|_| HeldKind::Folder)
    }

    /// The children of the folder at `relative` (`""` for the root), each once, in no set order;
    /// `None` when no folder is there. O(files below it).
    pub(crate) fn children(&self, relative: &str) -> Option<Vec<HeldChild>> {
        if self.kind_at(relative) != Some(HeldKind::Folder) {
            return None;
        }
        let prefix = if relative.is_empty() {
            String::new()
        } else {
            format!("{relative}/")
        };
        let held = self.files.read().unwrap_or_else(PoisonError::into_inner);
        let mut children: Vec<HeldChild> = Vec::new();
        for (key, file) in held.range(prefix.clone()..) {
            let Some(rest) = key.strip_prefix(&prefix) else {
                break;
            };
            match rest.split_once('/') {
                Some((folder, _)) => {
                    if children.last().is_none_or(|last| last.name != folder) {
                        children.push(HeldChild {
                            name: folder.to_string(),
                            kind: HeldKind::Folder,
                            file: None,
                        });
                    }
                }
                None => children.push(HeldChild {
                    name: rest.to_string(),
                    kind: HeldKind::File,
                    file: Some(file.clone()),
                }),
            }
        }
        Some(children)
    }
}

/// The held folder `path` is in and its path below it (`""` for the root), or `None` for a path
/// that is not below [`MEMORY_ROOT`]. A folder no longer held answers `Some((None, _))`: its paths
/// name nothing, and must not be looked for on disk either.
pub(crate) fn held_at(path: &Path) -> Option<(Option<Arc<MemoryFolder>>, String)> {
    let below = path.strip_prefix(MEMORY_ROOT).ok()?;
    let mut parts = below.components();
    let number: u64 = match parts.next() {
        Some(Component::Normal(number)) => number.to_str()?.parse().ok()?,
        _ => return None,
    };
    let relative: Vec<&str> = parts
        .map(|part| match part {
            Component::Normal(name) => name.to_str(),
            _ => None,
        })
        .collect::<Option<_>>()
        .unwrap_or_default();
    let folder = HELD
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .get(&number)
        .and_then(Weak::upgrade);
    Some((folder, relative.join("/")))
}

/// What a path names among the held folders.
pub(crate) enum HeldFile {
    /// A path on the disk, not below [`MEMORY_ROOT`].
    OnDisk,
    /// A held path with no file.
    Missing,
    File(MemoryFile),
}

/// The held file at `path`.
pub(crate) fn held_file(path: &Path) -> HeldFile {
    match held_at(path) {
        None => HeldFile::OnDisk,
        Some((folder, relative)) => folder
            .and_then(|folder| folder.file(&relative))
            .map_or(HeldFile::Missing, HeldFile::File),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(relative: &str, text: &str) -> MemoryFileIn {
        MemoryFileIn {
            relative: relative.into(),
            modified_ms: 1_750_000_000_000,
            bytes: Some(text.as_bytes().to_vec()),
        }
    }

    #[test]
    fn a_held_folder_lists_its_children_and_is_gone_once_dropped() {
        let folder = MemoryFolder::new(vec![
            file("a.md", "a"),
            file("d/b.md", "b"),
            file("d/e/c.md", "c"),
        ])
        .unwrap();
        let names = |relative: &str| {
            let mut names: Vec<(String, HeldKind)> = folder
                .children(relative)
                .unwrap()
                .into_iter()
                .map(|child| (child.name, child.kind))
                .collect();
            names.sort();
            names
        };
        assert_eq!(
            names(""),
            [
                ("a.md".into(), HeldKind::File),
                ("d".into(), HeldKind::Folder)
            ]
        );
        assert_eq!(
            names("d"),
            [
                ("b.md".into(), HeldKind::File),
                ("e".into(), HeldKind::Folder)
            ]
        );
        assert!(folder.children("a.md").is_none());
        let path = folder.path().join("d/b.md");
        assert!(matches!(held_file(&path), HeldFile::File(file) if &*file.bytes == b"b"));
        drop(folder);
        assert!(
            matches!(held_file(&path), HeldFile::Missing),
            "a dropped folder holds nothing"
        );
        assert!(
            matches!(held_file(Path::new("/tmp/a.md")), HeldFile::OnDisk),
            "a disk path is not held"
        );
    }

    #[test]
    fn a_path_that_leaves_the_folder_refuses_the_batch() {
        for refused in [
            "",
            "/etc/hosts",
            "../a.md",
            "a/../../b.md",
            "./a.md",
            "a\\b.md",
        ] {
            assert_eq!(
                MemoryFolder::new(vec![file(refused, "x")]).unwrap_err(),
                MemoryFolderError::PathOutside,
                "{refused}"
            );
        }
    }

    #[test]
    fn a_rewrite_is_a_new_version_even_at_the_same_size_and_time() {
        let folder = MemoryFolder::new(vec![file("a.md", "a")]).unwrap();
        let before = folder.file("a.md").unwrap().stamp;
        folder.write(vec![file("a.md", "b")]).unwrap();
        assert_ne!(folder.file("a.md").unwrap().stamp, before);
        folder
            .write(vec![MemoryFileIn {
                relative: "a.md".into(),
                modified_ms: 0,
                bytes: None,
            }])
            .unwrap();
        assert!(folder.file("a.md").is_none());
    }
}
