//! What the line scanners found in Ruby, C# and PHP files, which the survey has no syntax tree for,
//! kept between calls of one server process by the file's stamp (device, inode, size, modification
//! and change times). A call asks one `stat` per such file; only one whose stamp moved is read and
//! scanned again.
//!
//! A file that had not settled (`confined_files::SETTLE_NANOSECONDS`) when it was read is not kept:
//! a second write in the clock's grain would change no stamp. Windows gives no stamp
//! (`confined_files::moves_change_time`), so there each call reads the file. No lock is held while a
//! file is read or scanned.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, LazyLock, Mutex, MutexGuard, PoisonError};

use confined_files::{DiskSource, FileStamp, SourceFiles, SourceRoot, now_nanoseconds};

use crate::file_outline::{OutlineDeclaration, outline_file};
use crate::opened_file::MAX_FILE_BYTES;
use crate::product_index::absolute_below;

/// Files whose declarations are kept; past it all are dropped and the next call scans its own.
const SCANNED_FILES: usize = 20_000;

struct KeptDeclarations {
    stamp: FileStamp,
    declarations: Arc<Vec<OutlineDeclaration>>,
}

static KEPT: LazyLock<Mutex<HashMap<PathBuf, KeptDeclarations>>> = LazyLock::new(Mutex::default);

fn locked() -> MutexGuard<'static, HashMap<PathBuf, KeptDeclarations>> {
    KEPT.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Whether a file with this stamp has settled, judged now: the moment a stamp is served.
pub fn is_settled(stamp: FileStamp) -> bool {
    stamp.is_settled_at(now_nanoseconds())
}

/// The code declarations of the Ruby, C# or PHP file at `path`; none when it is missing, unreadable
/// or past the size a read opens.
pub fn kept_line_scanned_declarations(
    root: &SourceRoot,
    path: &str,
) -> Arc<Vec<OutlineDeclaration>> {
    let absolute = absolute_below(root, path);
    let source = DiskSource::new(root, MAX_FILE_BYTES);
    let read_at = now_nanoseconds();
    let stamp = source.stamp(&absolute);
    if let Some(held) = locked().get(&absolute)
        && Some(held.stamp) == stamp
    {
        return Arc::clone(&held.declarations);
    }
    let Ok(text) = source.read_text(&absolute) else {
        return Arc::default();
    };
    let mut declarations = outline_file(&text, path).declarations;
    declarations.retain(|declaration| declaration.kind.is_code());
    let declarations = Arc::new(declarations);
    if let Some(stamp) = stamp.filter(|stamp| stamp.is_settled_at(read_at)) {
        let mut kept = locked();
        if kept.len() >= SCANNED_FILES {
            kept.clear();
        }
        let declarations = Arc::clone(&declarations);
        kept.insert(
            absolute,
            KeptDeclarations {
                stamp,
                declarations,
            },
        );
    }
    declarations
}

#[cfg(test)]
#[expect(
    clippy::disallowed_methods,
    reason = "the test plants a file and resolves its folder, which the crate otherwise never does"
)]
mod tests {
    use std::time::Duration;

    use confined_files::ScanRoots;

    use super::*;

    #[test]
    fn a_file_is_kept_once_it_is_older_than_the_racy_window_and_read_again_when_its_stamp_moves() {
        let base = tempfile::tempdir().expect("temp dir");
        let folder = base.path().canonicalize().expect("real");
        let root = ScanRoots::new(folder.clone(), folder.clone())
            .expect("roots")
            .allow(&folder, "rootPath")
            .expect("allowed");
        let read = || kept_line_scanned_declarations(&root, "a.rb");
        let path = folder.join("a.rb");
        std::fs::write(&path, "def one\nend\n").expect("file");
        let fresh = read();
        assert!(
            !Arc::ptr_eq(&fresh, &read()),
            "a second write in the clock's grain would change no stamp, so a file written this \
             second is read every time"
        );
        std::thread::sleep(Duration::from_millis(2_200));
        let settled = read();
        assert_eq!(
            Arc::ptr_eq(&settled, &read()),
            !cfg!(windows),
            "kept, except on Windows, where no stamp proves the bytes and each call reads the file"
        );
        assert_eq!(settled.len(), 1);
        std::fs::write(&path, "def one\nend\ndef two\nend\n").expect("file");
        assert_eq!(read().len(), 2);
    }
}
