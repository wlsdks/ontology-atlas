//! Where Atlas's own server leaves what its tools wrote, while a run of an agent uses them. It holds the
//! names of files and the hashes of their texts, and goes with the run.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use serde::Deserialize;
use tempfile::TempDir;

/// The variable that names the file to the server.
pub const RECEIPTS_VARIABLE: &str = "OATLAS_WRITE_RECEIPTS";
const FOLDER_PREFIX: &str = "atlas-receipts-";
const FILE: &str = "written.jsonl";
/// Locked as long as the run is there. A file of its own, as a lock may keep the server from writing.
const IN_USE: &str = "in-use";
/// The name it has until it is locked, so no one ever finds it unlocked while its run is there.
const NOT_LOCKED_YET: &str = "in-use-soon";
const MOST_AT_ONCE: u64 = 16 * 1024 * 1024;

/// What one of Atlas's own tools did to a file, by the hashes of the texts. `None` is no file.
#[derive(Debug, PartialEq, Eq, Deserialize)]
pub struct Receipt {
    /// Below the folder.
    pub path: String,
    pub before: Option<String>,
    pub after: Option<String>,
}

/// What Atlas's own server left since the last time.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Receipts {
    pub written: Vec<Receipt>,
    /// How many calls it finished. Each of them left a receipt for all that it wrote.
    pub finished_calls: usize,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Line {
    Wrote(Receipt),
    Finished { finished: bool },
}

pub struct ReceiptsFile {
    path: PathBuf,
    read_until: u64,
    _in_use: File,
    /// Is removed as this is dropped.
    _folder: TempDir,
}

/// Removes what a crash of Atlas left. A folder without its lock may be just begun, so it stays.
fn clear_left(temporary: &Path, remove: impl Fn(&Path) -> io::Result<()>) {
    let entries = fs::read_dir(temporary).into_iter().flatten().flatten();
    for entry in entries {
        let is_ours = entry
            .file_name()
            .as_encoded_bytes()
            .starts_with(FOLDER_PREFIX.as_bytes());
        // The entry itself, so no link is followed.
        if !is_ours || !entry.file_type().is_ok_and(|kind| kind.is_dir()) {
            continue;
        }
        let Ok(in_use) = File::open(entry.path().join(IN_USE)) else {
            continue;
        };
        // Held until the folder is gone, so two that clear at once do not both remove it.
        if in_use.try_lock().is_ok()
            && let Err(error) = remove(&entry.path())
        {
            log::warn!("the receipts of a run that ended stay for now: {error}");
        }
    }
}

/// `before_it_has_its_name` is the moment in which another start of Atlas may look.
fn marked_in_use(folder: &Path, before_it_has_its_name: impl FnOnce()) -> io::Result<File> {
    let unnamed = folder.join(NOT_LOCKED_YET);
    let in_use = File::create_new(&unnamed)?;
    in_use.lock()?;
    before_it_has_its_name();
    fs::rename(unnamed, folder.join(IN_USE))?;
    Ok(in_use)
}

impl ReceiptsFile {
    /// For this account alone.
    pub fn create() -> io::Result<Self> {
        Self::create_in(&std::env::temp_dir())
    }

    fn create_in(temporary: &Path) -> io::Result<Self> {
        clear_left(temporary, |folder| fs::remove_dir_all(folder));
        let folder = tempfile::Builder::new()
            .prefix(FOLDER_PREFIX)
            .tempdir_in(temporary)?;
        let in_use = marked_in_use(folder.path(), || {})?;
        let path = folder.path().join(FILE);
        OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)?;
        Ok(Self {
            path,
            read_until: 0,
            _in_use: in_use,
            _folder: folder,
        })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Those that came since the last time. One that cannot be read proves nothing.
    pub fn new_ones(&mut self) -> Receipts {
        let Ok(written) = self.read_on() else {
            return Receipts::default();
        };
        // One that is being written has no end yet.
        let Some(end) = written.iter().rposition(|byte| *byte == b'\n') else {
            return Receipts::default();
        };
        let (whole, _) = written.split_at(end + 1);
        self.read_until += u64::try_from(whole.len()).unwrap_or(0);
        let mut receipts = Receipts::default();
        for line in whole.split(|byte| *byte == b'\n') {
            match serde_json::from_slice(line) {
                Ok(Line::Wrote(receipt)) => receipts.written.push(receipt),
                Ok(Line::Finished { finished }) => {
                    receipts.finished_calls += usize::from(finished);
                }
                Err(_) => {}
            }
        }
        receipts
    }

    fn read_on(&self) -> io::Result<Vec<u8>> {
        let mut file = File::open(&self.path)?;
        file.seek(SeekFrom::Start(self.read_until))?;
        let mut written = Vec::new();
        file.take(MOST_AT_ONCE).read_to_end(&mut written)?;
        Ok(written)
    }
}

#[cfg(test)]
mod tests {
    use std::io::Write as _;

    use super::*;

    #[test]
    fn each_receipt_is_read_once_and_only_when_it_is_whole() {
        let mut receipts = ReceiptsFile::create().unwrap();
        let mut file = OpenOptions::new()
            .append(true)
            .open(receipts.path())
            .unwrap();
        let mut writes = |text: &str| file.write_all(text.as_bytes()).unwrap();
        assert_eq!(receipts.new_ones(), Receipts::default());
        writes("{\"path\":\"a.md\",\"before\":null,\"after\":\"1\"}\nno receipt\n{\"path\":\"b");
        let made = Receipt {
            path: "a.md".into(),
            before: None,
            after: Some("1".into()),
        };
        assert_eq!(receipts.new_ones().written, [made]);
        assert_eq!(receipts.new_ones(), Receipts::default());
        writes(".md\",\"before\":\"1\",\"after\":null}\n{\"finished\":true}\n");
        let rest = receipts.new_ones();
        assert_eq!((rest.written.len(), rest.finished_calls), (1, 1));
        let folder = receipts.path().parent().unwrap().to_owned();
        drop(receipts);
        assert!(!folder.exists());
    }

    #[test]
    fn a_run_that_begins_is_never_taken_for_one_that_was_left() {
        let temporary = tempfile::tempdir().unwrap();
        let begins = temporary.path().join("atlas-receipts-begins");
        fs::create_dir(&begins).unwrap();
        let clears = || clear_left(temporary.path(), |folder| fs::remove_dir_all(folder));
        let in_use = marked_in_use(&begins, clears).unwrap();
        clears();
        assert!(begins.join(IN_USE).exists());
        drop(in_use);
        clears();
        assert!(!begins.exists());
    }

    #[test]
    fn what_was_left_is_locked_while_it_is_removed() {
        let temporary = tempfile::tempdir().unwrap();
        let left = temporary.path().join("atlas-receipts-left");
        fs::create_dir(&left).unwrap();
        fs::write(left.join(IN_USE), "").unwrap();
        let removed = std::cell::Cell::new(0);
        clear_left(temporary.path(), |folder| {
            removed.set(removed.get() + 1);
            assert!(File::open(folder.join(IN_USE))?.try_lock().is_err());
            clear_left(temporary.path(), |_| panic!("removed twice at once"));
            fs::remove_dir_all(folder)
        });
        assert!(removed.get() == 1 && !left.exists());
    }

    #[test]
    fn a_crash_leaves_the_receipts_only_until_the_next_run() {
        let temporary = tempfile::tempdir().unwrap();
        let runs = ReceiptsFile::create_in(temporary.path()).unwrap();
        let left = temporary.path().join("atlas-receipts-left");
        fs::create_dir(&left).unwrap();
        fs::write(left.join(FILE), "{}").unwrap();
        fs::write(left.join(IN_USE), "").unwrap();
        let just_begun = temporary.path().join("atlas-receipts-begun");
        fs::create_dir(&just_begun).unwrap();
        let another = temporary.path().join("notes");
        fs::create_dir(&another).unwrap();
        let _next = ReceiptsFile::create_in(temporary.path()).unwrap();
        assert!(!left.exists());
        assert!(runs.path().exists() && just_begun.exists() && another.exists());
    }
}
