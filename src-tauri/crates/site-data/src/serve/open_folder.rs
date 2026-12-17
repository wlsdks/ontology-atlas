//! The open folder of a faked app runtime, held by `open-folder` as the app holds it: the caller
//! sends each file once and then the files of each batch, and gets back the messages the app's
//! channel would carry. The files are written to a private folder the program removes when it lets
//! the open go, so they are read through the same confined walk the app reads a folder by.
//!
//! ```text
//! {"command":"open_vault_start","files":[{"relativePath":"domains/a.md","mtimeMs":…,"bytes":"…"}]}
//! {"command":"open_vault_changed","openId":1,"files":[{"relativePath":"domains/a.md","mtimeMs":…,"bytes":null}]}
//! {"command":"open_vault_resync","openId":1}
//! ```
//!
//! A file whose `bytes` is `null` was deleted. Each answer is `{"openId":…,"messages":[…]}`.

use std::collections::VecDeque;
use std::fs::{self, File};
use std::io;
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use confined_files::VaultRoot;
use open_folder::{Cancellation, FolderMessage, OpenFolder, PathBatch};
use serde::{Deserialize, Serialize};

/// More than the folders one test's pages have open together.
const OPENS_HELD: usize = 8;

/// The open was never made here, or has been let go: the app's `stale-open`.
const STALE_OPEN: &str = "stale-open";
/// A path that would leave the folder, or bytes that are no base64.
const FILE_MALFORMED: &str = "file-malformed";
const WRITE_FAILED: &str = "write-failed";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct SentFile {
    relative_path: String,
    mtime_ms: i64,
    /// Base64; `None` for a file the batch deleted.
    bytes: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Told {
    open_id: u32,
    messages: Vec<FolderMessage>,
}

struct Held {
    folder: OpenFolder,
    /// Removed when the open is let go.
    dir: tempfile::TempDir,
}

/// The last [`OPENS_HELD`] opens, the newest last.
#[derive(Default)]
pub(super) struct HeldFolders {
    held: VecDeque<Held>,
    last_open_id: u32,
}

impl HeldFolders {
    /// Writes `files` to a new folder and reads it as the app's `open_vault_start` does. O(bytes).
    pub(super) fn start(&mut self, files: &[SentFile]) -> Result<Told, &'static str> {
        let dir = tempfile::tempdir().map_err(|_| WRITE_FAILED)?;
        let root = dir.path().canonicalize().map_err(|_| WRITE_FAILED)?;
        for file in files {
            write(&root, file)?;
        }
        let vault = VaultRoot::open(&root).map_err(|_| WRITE_FAILED)?;
        self.last_open_id = self.last_open_id.checked_add(1).unwrap_or(1);
        let mut held = Held {
            folder: OpenFolder::new(vault, self.last_open_id),
            dir,
        };
        let messages = told(|receiver| held.folder.open(&Cancellation::default(), receiver));
        self.held.push_back(held);
        if self.held.len() > OPENS_HELD {
            self.held.pop_front();
        }
        Ok(Told {
            open_id: self.last_open_id,
            messages,
        })
    }

    /// Writes the batch's files and applies it as the app's watcher hands one on. O(bytes of the
    /// batch), then the folder's own cost of a change.
    pub(super) fn changed(
        &mut self,
        open_id: u32,
        files: &[SentFile],
    ) -> Result<Told, &'static str> {
        let held = self.held_as(open_id)?;
        let root = held.dir.path().canonicalize().map_err(|_| WRITE_FAILED)?;
        for file in files {
            write(&root, file)?;
        }
        let batch = PathBatch {
            paths: files
                .iter()
                .map(|file| file.relative_path.clone())
                .collect(),
            rescan: false,
        };
        let messages = told(|receiver| {
            held.folder
                .apply(&batch, &Cancellation::default(), receiver);
        });
        Ok(Told { open_id, messages })
    }

    pub(super) fn resync(&mut self, open_id: u32) -> Result<Told, &'static str> {
        let held = self.held_as(open_id)?;
        let messages = told(|receiver| held.folder.resync(&Cancellation::default(), receiver));
        Ok(Told { open_id, messages })
    }

    fn held_as(&mut self, open_id: u32) -> Result<&mut Held, &'static str> {
        self.held
            .iter_mut()
            .find(|held| held.folder.open_id() == open_id)
            .ok_or(STALE_OPEN)
    }
}

fn told(run: impl FnOnce(&mut dyn open_folder::Receiver)) -> Vec<FolderMessage> {
    let mut messages = Vec::new();
    run(&mut |message: FolderMessage| messages.push(message));
    messages
}

/// `relative` under `root`, or `None` when it names the root itself or leaves it.
fn inside(root: &Path, relative: &str) -> Option<PathBuf> {
    let path = Path::new(relative);
    let is_plain = !relative.contains('\\')
        && path.components().count() > 0
        && path
            .components()
            .all(|part| matches!(part, Component::Normal(_)));
    is_plain.then(|| root.join(path))
}

fn write(root: &Path, file: &SentFile) -> Result<(), &'static str> {
    let path = inside(root, &file.relative_path).ok_or(FILE_MALFORMED)?;
    let Some(bytes) = &file.bytes else {
        return match fs::remove_file(&path) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(WRITE_FAILED),
            _ => Ok(()),
        };
    };
    let bytes = STANDARD.decode(bytes).map_err(|_| FILE_MALFORMED)?;
    let written = (|| {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(&path, bytes)?;
        let modified = UNIX_EPOCH + Duration::from_millis(file.mtime_ms.max(0).unsigned_abs());
        File::options()
            .write(true)
            .open(&path)?
            .set_modified(modified)
    })();
    written.map_err(|_| WRITE_FAILED)
}

#[cfg(test)]
mod tests {
    use super::inside;
    use std::path::Path;

    #[test]
    fn only_a_path_inside_the_folder_is_written() {
        let root = Path::new("/held");
        assert_eq!(
            inside(root, "domains/a.md").as_deref(),
            Some(Path::new("/held/domains/a.md"))
        );
        for refused in [
            "",
            "/etc/hosts",
            "../a.md",
            "a/../../b.md",
            "./a.md",
            "a\\b.md",
        ] {
            assert_eq!(inside(root, refused), None, "{refused}");
        }
    }
}
