//! Where Atlas's own server leaves what its tools wrote, while a run of an agent uses them. It holds the
//! names of files and the hashes of their texts, and goes with the run.

use std::fs::{File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use serde::Deserialize;
use tempfile::TempDir;

/// The variable that names the file to the server.
pub const RECEIPTS_VARIABLE: &str = "OATLAS_WRITE_RECEIPTS";
const FOLDER_PREFIX: &str = "atlas-receipts-";
const FILE: &str = "written.jsonl";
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
    /// Is removed as this is dropped.
    _folder: TempDir,
}

impl ReceiptsFile {
    /// For this account alone.
    pub fn create() -> io::Result<Self> {
        let folder = tempfile::Builder::new().prefix(FOLDER_PREFIX).tempdir()?;
        let path = folder.path().join(FILE);
        OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)?;
        Ok(Self {
            path,
            read_until: 0,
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
}
