//! One source folder as the project-source probe looks at it: the names in a folder, what a name is
//! without following a link, a link's target, and the first bytes of a regular file.
//!
//! The probe fingerprints a folder a person connected, so it may not follow a link out of it: a
//! listing reports a link as nothing, a file is opened by a handle that refuses a link, and a
//! link is described by its own target text. Nothing here opens a file the probe was not asked
//! about by name.

use std::ffi::OsString;
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use crate::literal_path::{literal_path, plain_path};
use crate::modified_time::ModifiedTime;
use crate::plain_file;
use crate::real_paths::real_path;
use crate::source_access::EntryKind;

/// One name in a listed folder: a file or a folder. A link, a device and a pipe are not listed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProbeEntry {
    pub name: String,
    pub is_directory: bool,
}

/// What a name is, as the file system says without following a link.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ProbeFacts {
    pub kind: EntryKind,
    pub size: u64,
    /// The modification time in whole milliseconds since the epoch, as Node's `Math.trunc(mtimeMs)`.
    pub modified_ms: i64,
    /// Kept in the cloud and not on this disk, so that listing or reading it would download it.
    pub is_only_in_the_cloud: bool,
}

/// The two ends of a file, so a log of any length costs the same to look at.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProbedEnds {
    /// The first bytes, or the whole file.
    pub head: Vec<u8>,
    /// The last bytes; empty when `head` is the whole file.
    pub tail: Vec<u8>,
    pub is_whole: bool,
}

/// A folder opened for probing: its real path, known to be a folder.
#[derive(Debug, Clone)]
pub struct ProbeFolder {
    root: PathBuf,
}

impl ProbeFolder {
    /// The folder `path` names with every link resolved; an error when it is not a folder.
    pub fn open(path: &Path) -> io::Result<Self> {
        let root = real_path(path)?;
        if !std::fs::metadata(literal_path(&root))?.is_dir() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "project source root must be a directory",
            ));
        }
        Ok(Self { root })
    }

    pub fn path(&self) -> &Path {
        &self.root
    }

    /// When the folder itself was made; a rename keeps it. `None` on a disk that does not say.
    pub fn made_at(&self) -> Option<SystemTime> {
        let facts = std::fs::metadata(literal_path(&self.root)).ok()?;
        facts.created().ok()
    }

    fn at(&self, relative: &str) -> PathBuf {
        if relative.is_empty() {
            self.root.clone()
        } else {
            self.root.join(relative)
        }
    }

    /// The files and folders directly below `relative` (`""` is the root), in no order.
    pub fn list(&self, relative: &str) -> io::Result<Vec<ProbeEntry>> {
        let mut entries = Vec::new();
        for entry in std::fs::read_dir(literal_path(&self.at(relative)))? {
            let entry = entry?;
            let kind = entry.file_type()?;
            if kind.is_dir() || kind.is_file() {
                entries.push(ProbeEntry {
                    name: entry.file_name().to_string_lossy().into_owned(),
                    is_directory: kind.is_dir(),
                });
            }
        }
        Ok(entries)
    }

    /// Every name directly below `relative`, links too, in no order.
    pub fn names(&self, relative: &str) -> io::Result<Vec<OsString>> {
        std::fs::read_dir(literal_path(&self.at(relative)))?
            .map(|entry| Ok(entry?.file_name()))
            .collect()
    }

    /// What `relative` is, a link being a link; `None` when nothing is there.
    pub fn facts(&self, relative: &str) -> io::Result<Option<ProbeFacts>> {
        let metadata = match std::fs::symlink_metadata(literal_path(&self.at(relative))) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error),
        };
        let kind = metadata.file_type();
        let kind = if kind.is_symlink() {
            EntryKind::Symlink
        } else if kind.is_file() {
            EntryKind::File
        } else if kind.is_dir() {
            EntryKind::Directory
        } else {
            EntryKind::Other
        };
        let modified_ms = ModifiedTime::of(&metadata).map_or(0, ModifiedTime::whole_milliseconds);
        Ok(Some(ProbeFacts {
            kind,
            size: metadata.len(),
            modified_ms,
            is_only_in_the_cloud: only_in_the_cloud(&metadata),
        }))
    }

    /// Whether a regular file is at `relative`, never through a link.
    pub fn has_file(&self, relative: &str) -> bool {
        matches!(self.facts(relative), Ok(Some(facts)) if facts.kind == EntryKind::File)
    }

    /// The text a link holds, not what it points to.
    pub fn link_target(&self, relative: &str) -> io::Result<Vec<u8>> {
        let target = std::fs::read_link(literal_path(&self.at(relative)))?;
        Ok(target.to_string_lossy().into_owned().into_bytes())
    }

    /// At most `limit` bytes from the start of the regular file at `relative`; a link is refused.
    pub fn read_prefix(&self, relative: &str, limit: u64) -> io::Result<Vec<u8>> {
        let file = plain_file::open_read(&self.at(relative))?;
        let mut bytes = Vec::new();
        file.take(limit).read_to_end(&mut bytes)?;
        Ok(bytes)
    }

    /// The first `head` and the last `tail` bytes of the regular file at `relative`, or all of it when
    /// it holds no more than both. A link, a pipe and a device are refused.
    pub fn read_ends(&self, relative: &str, head: u64, tail: u64) -> io::Result<ProbedEnds> {
        let mut file = plain_file::open_read(&self.at(relative))?;
        let facts = plain_file::facts_of(&file)?;
        if !facts.regular {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "not a regular file",
            ));
        }
        let is_whole = facts.size <= head.saturating_add(tail);
        let mut ends = ProbedEnds {
            head: Vec::new(),
            tail: Vec::new(),
            is_whole,
        };
        let first = if is_whole { head + tail } else { head };
        (&mut file).take(first).read_to_end(&mut ends.head)?;
        if !is_whole {
            file.seek(SeekFrom::Start(facts.size - tail))?;
            file.take(tail).read_to_end(&mut ends.tail)?;
        }
        Ok(ends)
    }

    /// The regular file at `relative`, open for reading. A link anywhere below the folder is refused, also one
    /// that was put there a moment ago: what is judged is where the open file is.
    pub fn open_file(&self, relative: &str) -> io::Result<File> {
        let file = plain_file::open_read(&self.at(relative))?;
        let is_there = plain_file::facts_of(&file)?.regular
            && plain_path(&plain_file::path_of(&file)?) == plain_path(&self.at(relative));
        is_there
            .then_some(file)
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "not a file of this folder"))
    }

    /// Whether `relative` is kept in the cloud and not on this disk, so that listing or reading it
    /// would download it. Asked of the name alone.
    pub fn is_only_in_the_cloud(&self, relative: &str) -> bool {
        is_only_in_the_cloud(&self.at(relative))
    }
}

/// As [`ProbeFolder::is_only_in_the_cloud`], of any path.
pub(crate) fn is_only_in_the_cloud(path: &Path) -> bool {
    std::fs::symlink_metadata(literal_path(path)).is_ok_and(|metadata| only_in_the_cloud(&metadata))
}

#[cfg(target_os = "macos")]
fn only_in_the_cloud(metadata: &std::fs::Metadata) -> bool {
    use std::os::macos::fs::MetadataExt;
    /// From `<sys/stat.h>`.
    const SF_DATALESS: u32 = 0x4000_0000;
    metadata.st_flags() & SF_DATALESS != 0
}

#[cfg(windows)]
fn only_in_the_cloud(metadata: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_OFFLINE: u32 = 0x0000_1000;
    const FILE_ATTRIBUTE_RECALL_ON_OPEN: u32 = 0x0004_0000;
    const FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS: u32 = 0x0040_0000;
    const ELSEWHERE: u32 = FILE_ATTRIBUTE_OFFLINE
        | FILE_ATTRIBUTE_RECALL_ON_OPEN
        | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS;
    metadata.file_attributes() & ELSEWHERE != 0
}

#[cfg(not(any(target_os = "macos", windows)))]
const fn only_in_the_cloud(_: &std::fs::Metadata) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_listing_names_files_and_folders_and_leaves_out_a_link() {
        let folder = tempfile::tempdir().expect("temp dir");
        std::fs::create_dir(folder.path().join("src")).expect("folder");
        std::fs::write(folder.path().join("a.txt"), b"a").expect("file");
        #[cfg(unix)]
        std::os::unix::fs::symlink("a.txt", folder.path().join("link")).expect("link");
        let probe = ProbeFolder::open(folder.path()).expect("opens");
        let mut names: Vec<(String, bool)> = probe
            .list("")
            .expect("lists")
            .into_iter()
            .map(|entry| (entry.name, entry.is_directory))
            .collect();
        names.sort();
        assert_eq!(
            names,
            vec![("a.txt".to_string(), false), ("src".to_string(), true)]
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_link_is_described_by_its_target_text_and_never_read_through() {
        let folder = tempfile::tempdir().expect("temp dir");
        std::fs::write(folder.path().join("a.txt"), b"secret").expect("file");
        std::os::unix::fs::symlink("a.txt", folder.path().join("link")).expect("link");
        let probe = ProbeFolder::open(folder.path()).expect("opens");
        assert_eq!(
            probe.facts("link").expect("facts").expect("there").kind,
            EntryKind::Symlink
        );
        assert_eq!(probe.link_target("link").expect("target"), b"a.txt");
        assert!(probe.read_prefix("link", 100).is_err());
        assert_eq!(probe.read_prefix("a.txt", 3).expect("reads"), b"sec");
    }

    #[test]
    fn the_ends_of_a_long_file_are_read_and_a_short_one_is_read_whole() {
        let folder = tempfile::tempdir().expect("temp dir");
        std::fs::write(folder.path().join("log"), b"first....last").expect("file");
        let probe = ProbeFolder::open(folder.path()).expect("opens");
        let ends = probe.read_ends("log", 5, 4).expect("reads");
        assert_eq!((ends.head, ends.tail), (b"first".into(), b"last".into()));
        assert!(!ends.is_whole);
        let whole = probe.read_ends("log", 9, 4).expect("reads");
        assert_eq!(whole.head, b"first....last");
        assert!(whole.is_whole && whole.tail.is_empty());
        let facts = probe.facts("log").expect("facts").expect("there");
        assert!(!facts.is_only_in_the_cloud);
    }

    #[cfg(unix)]
    #[test]
    fn a_pipe_and_a_link_in_place_of_a_log_are_refused_without_waiting() {
        let folder = tempfile::tempdir().expect("temp dir");
        let made = std::process::Command::new("mkfifo")
            .arg(folder.path().join("pipe"))
            .status()
            .expect("run mkfifo");
        assert!(made.success());
        std::os::unix::fs::symlink("/etc/hosts", folder.path().join("link")).expect("link");
        let probe = ProbeFolder::open(folder.path()).expect("opens");
        assert!(probe.read_ends("pipe", 5, 5).is_err());
        assert!(probe.read_ends("link", 5, 5).is_err());
    }

    #[test]
    fn a_path_that_is_a_file_is_not_a_project_source_root() {
        let folder = tempfile::tempdir().expect("temp dir");
        let file = folder.path().join("a.txt");
        std::fs::write(&file, b"a").expect("file");
        let error = ProbeFolder::open(&file).expect_err("a file is no folder");
        assert_eq!(error.to_string(), "project source root must be a directory");
    }
}
