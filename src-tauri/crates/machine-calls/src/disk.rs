//! The room left on a disk, and on macOS what a folder would give back to it.

use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::io;
use std::path::Path;

#[cfg(target_os = "macos")]
pub use crate::macos::disk::{held_alone, on_utility_threads, volume};

/// A volume, as `volume` reads it on macOS.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Volume {
    pub total: u64,
    /// Bytes the current user may still write.
    pub free: u64,
    /// Its number while it is mounted, no other volume's.
    pub device: u64,
    /// It is a disk of this computer and tells how much a file holds alone.
    pub is_local_apfs: bool,
}

/// What the files of some folders of one volume hold alone, each file read once. Folders read apart are
/// counted together by [`Held::with`].
#[derive(Debug, Default)]
pub struct Held {
    so_far: Vec<u64>,
    /// Of the files with one name.
    bytes: u64,
    /// Those of them in a folder counted apart.
    bytes_apart: u64,
    /// Those with more, by their number on the volume.
    linked: HashMap<u64, Linked>,
}

#[derive(Debug)]
struct Linked {
    names: u32,
    names_seen: u32,
    names_apart: u32,
    bytes: u64,
}

impl Held {
    /// For each folder in the order asked, the bytes the disk gains when it and all before it go.
    pub fn so_far(&self) -> &[u64] {
        &self.so_far
    }

    /// The bytes the disk gains when all of it goes. O(files with several names).
    pub fn total(&self) -> u64 {
        let whole = self.linked.values();
        let whole = whole.filter(|file| file.names_seen >= file.names);
        whole.fold(self.bytes, |all, file| all.saturating_add(file.bytes))
    }

    /// The bytes of the files with one name, a part of [`Self::total`] that costs no look at the others.
    #[cfg(target_os = "macos")]
    pub(crate) fn with_one_name(&self) -> u64 {
        self.bytes
    }

    /// The part of [`Self::total`] that goes with the folders counted apart: a file with another name beside
    /// them is not in it. O(files with several names).
    pub fn apart(&self) -> u64 {
        let whole = self.linked.values();
        let whole = whole.filter(|file| file.names_apart >= file.names);
        whole.fold(self.bytes_apart, |all, file| all.saturating_add(file.bytes))
    }

    /// Both, where neither holds a folder of the other. O(files with several names).
    #[must_use]
    pub fn with(mut self, other: Self) -> Self {
        self.bytes = self.bytes.saturating_add(other.bytes);
        self.bytes_apart = self.bytes_apart.saturating_add(other.bytes_apart);
        for (id, file) in other.linked {
            self.add_linked(id, file);
        }
        self.so_far.clear();
        self
    }

    #[cfg(target_os = "macos")]
    pub(crate) fn add_file(&mut self, id: u64, names: u32, bytes: u64, is_apart: bool) {
        if names <= 1 {
            self.bytes = self.bytes.saturating_add(bytes);
            if is_apart {
                self.bytes_apart = self.bytes_apart.saturating_add(bytes);
            }
            return;
        }
        let names_seen = 1;
        let file = Linked {
            names,
            names_seen,
            names_apart: u32::from(is_apart),
            bytes,
        };
        self.add_linked(id, file);
    }

    #[cfg(target_os = "macos")]
    pub(crate) fn end_folder(&mut self) {
        self.so_far.push(self.total());
    }

    fn add_linked(&mut self, id: u64, file: Linked) {
        match self.linked.entry(id) {
            Entry::Occupied(mut known) => {
                let known = known.get_mut();
                known.names_seen = known.names_seen.saturating_add(file.names_seen);
                known.names_apart = known.names_apart.saturating_add(file.names_apart);
            }
            Entry::Vacant(place) => {
                place.insert(file);
            }
        }
    }

    /// As if each byte were so many.
    #[cfg(any(test, feature = "test-hooks"))]
    #[must_use]
    pub fn times(mut self, scale: u64) -> Self {
        self.bytes *= scale;
        self.bytes_apart *= scale;
        self.so_far.iter_mut().for_each(|bytes| *bytes *= scale);
        for file in self.linked.values_mut() {
            file.bytes *= scale;
        }
        self
    }
}

/// Bytes the current user may still write on the volume holding `path`, which must exist.
#[cfg(unix)]
pub fn free_space(path: &Path) -> io::Result<u64> {
    let stats = rustix::fs::statvfs(path)?;
    Ok(stats.f_bavail.saturating_mul(stats.f_frsize))
}

/// Bytes the current user may still write on the volume holding `path`, which must exist.
#[cfg(windows)]
pub fn free_space(path: &Path) -> io::Result<u64> {
    crate::windows::free_space(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_s_disk_has_room_and_a_missing_path_is_an_error() {
        let folder = tempfile::tempdir().unwrap();
        assert!(free_space(folder.path()).unwrap() > 0);
        let missing = free_space(&folder.path().join("missing")).unwrap_err();
        assert_eq!(missing.kind(), io::ErrorKind::NotFound);
    }
}
