//! The files of a folder as they stand, ignored ones too, so that one written since tells itself:
//! before the folder is deleted, and again as each file is.

use std::collections::HashSet;
use std::fs;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::io;
use std::path::Path;

use confined_files::FileStamp;

#[derive(Debug, Default, PartialEq, Eq)]
pub(super) struct Files {
    /// Every entry by a hash of its place and its version.
    versions: HashSet<u64>,
    /// The same, by what stays as other names of the file go: a package manager gives one file many
    /// names. A folder is told by what it is alone, since it changes as it is emptied.
    told_by: HashSet<u64>,
}

/// What a deletion left behind.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub(super) struct Left {
    /// Something that was not there as the files were read.
    pub(super) new: bool,
    /// Something the disk refused to delete.
    pub(super) refused: bool,
}

impl Left {
    fn count(&mut self, deleted: io::Result<()>) {
        match deleted {
            Ok(()) => {}
            // What stayed in it is told already, or came after it was emptied.
            Err(error) if error.kind() == io::ErrorKind::DirectoryNotEmpty => {
                self.new |= !self.refused;
            }
            Err(_) => self.refused = true,
        }
    }
}

fn hash_of(place: &Path, version: impl Hash) -> u64 {
    let mut hasher = DefaultHasher::new();
    place.hash(&mut hasher);
    version.hash(&mut hasher);
    hasher.finish()
}

/// How a deletion knows that `entry`, at `place` in its folder, is one that was read.
fn mark_of(place: &Path, stamp: FileStamp, is_folder: bool) -> u64 {
    if is_folder {
        hash_of(place, stamp.identity())
    } else {
        hash_of(place, stamp.of_its_content())
    }
}

impl Files {
    /// O(entries of `folder`, at any depth); no link is followed.
    pub(super) fn of(folder: &Path) -> io::Result<Self> {
        let mut files = Self::default();
        walk(folder, |place, stamp, is_folder| {
            files.versions.insert(hash_of(place, stamp));
            files.told_by.insert(mark_of(place, stamp, is_folder));
        })?;
        Ok(files)
    }

    /// Deletes `folder` as it was read: what is new in it, and each folder that holds such, stays.
    /// The `.git` file goes last, so whatever is left is still told as a worktree.
    pub(super) fn delete(&self, folder: &Path) -> Left {
        let mut left = Left::default();
        self.empty(folder, Path::new(""), &mut left);
        if left == Left::default() {
            self.delete_entry(&folder.join(".git"), Path::new(".git"), &mut left);
            left.count(fs::remove_dir(folder));
        }
        left
    }

    fn empty(&self, folder: &Path, place: &Path, left: &mut Left) {
        let Ok(entries) = fs::read_dir(folder) else {
            left.refused = true;
            return;
        };
        for entry in entries {
            let Ok(entry) = entry else {
                left.refused = true;
                continue;
            };
            let place = place.join(entry.file_name());
            if place != Path::new(".git") {
                self.delete_entry(&entry.path(), &place, left);
            }
        }
    }

    fn delete_entry(&self, path: &Path, place: &Path, left: &mut Left) {
        let facts = fs::symlink_metadata(path).and_then(|facts| {
            let stamp = FileStamp::of_name(path)?;
            Ok((stamp, facts.is_dir()))
        });
        let (stamp, is_folder) = match facts {
            Ok(facts) => facts,
            Err(error) => {
                left.refused |= error.kind() != io::ErrorKind::NotFound;
                return;
            }
        };
        if !self.told_by.contains(&mark_of(place, stamp, is_folder)) {
            left.new = true;
            return;
        }
        let deleted = if is_folder {
            self.empty(path, place, left);
            fs::remove_dir(path)
        } else {
            fs::remove_file(path)
        };
        left.count(deleted);
    }
}

/// The place of each file and link in `folder`, for a folder no Git can tell about.
pub(super) fn names_in(folder: &Path) -> io::Result<Vec<String>> {
    let mut names = Vec::new();
    walk(folder, |place, _, is_folder| {
        if !is_folder && place != Path::new(".git") {
            names.push(place.to_string_lossy().replace('\\', "/"));
        }
    })?;
    names.sort();
    Ok(names)
}

fn walk(folder: &Path, mut sees: impl FnMut(&Path, FileStamp, bool)) -> io::Result<()> {
    let mut folders = vec![folder.to_path_buf()];
    while let Some(inner) = folders.pop() {
        for entry in fs::read_dir(&inner)? {
            let entry = entry?;
            let path = entry.path();
            let is_folder = entry.file_type()?.is_dir();
            let place = path.strip_prefix(folder).unwrap_or(&path);
            sees(place, FileStamp::of_name(&path)?, is_folder);
            if is_folder {
                folders.push(path);
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder() -> tempfile::TempDir {
        let root = tempfile::tempdir().unwrap();
        fs::create_dir_all(root.path().join("deep/inner")).unwrap();
        for name in [".git", "a.txt", "deep/b.txt", "deep/inner/c.txt"] {
            fs::write(root.path().join(name), name).unwrap();
        }
        root
    }

    fn names(root: &Path) -> Vec<String> {
        names_in(root).unwrap()
    }

    #[test]
    fn a_folder_goes_whole_and_one_file_of_two_names_with_it() {
        let root = folder();
        let path = root.path().to_path_buf();
        fs::hard_link(path.join("a.txt"), path.join("deep/same.txt")).unwrap();
        let files = Files::of(&path).unwrap();
        assert_eq!(files.delete(&path), Left::default());
        assert!(!path.exists());
    }

    #[test]
    fn what_was_saved_since_stays_with_the_folders_that_hold_it() {
        type Saves = fn(&Path);
        let saves: [(&str, Saves, &str); 3] = [
            (
                "a new file",
                |root| fs::write(root.join("deep/new.txt"), "mine").unwrap(),
                "deep/new.txt",
            ),
            (
                "a new version",
                |root| fs::write(root.join("deep/inner/c.txt"), "mine too").unwrap(),
                "deep/inner/c.txt",
            ),
            (
                "a file put in its place",
                |root| {
                    fs::write(root.join("a.tmp"), "a.txt").unwrap();
                    fs::rename(root.join("a.tmp"), root.join("a.txt")).unwrap();
                },
                "a.txt",
            ),
        ];
        for (what, save, stays) in saves {
            let root = folder();
            let files = Files::of(root.path()).unwrap();
            save(root.path());
            assert_ne!(Files::of(root.path()).unwrap(), files, "{what}");
            let left = files.delete(root.path());
            assert_eq!((left.new, left.refused), (true, false), "{what}");
            assert_eq!(names(root.path()), [stays], "{what}");
            assert!(root.path().join(".git").is_file(), "{what}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn what_the_disk_keeps_is_not_told_as_new() {
        use std::os::unix::fs::PermissionsExt;

        let root = folder();
        let files = Files::of(root.path()).unwrap();
        let shut = root.path().join("deep/inner");
        let mode = |mode| fs::set_permissions(&shut, fs::Permissions::from_mode(mode)).unwrap();
        mode(0o500);
        let left = files.delete(root.path());
        mode(0o700);
        assert_eq!((left.new, left.refused), (false, true));
        assert_eq!(names(root.path()), ["deep/inner/c.txt"]);
    }
}
