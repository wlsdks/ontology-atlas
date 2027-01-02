//! Whether another program than the agent wrote a file last, as far as the computer tells.
//!
//! macOS leaves a mark on a file for whoever wrote, renamed or changed it last. A program hands its mark on to
//! all that it starts, so what an agent writes in a terminal of Atlas has the mark of Atlas. Programs that were
//! installed the same way can share one, and those of macOS leave none. So a mark that is not ours tells of
//! somebody else, and ours tells nothing. Apple does not document it: where Atlas itself gets none, nothing is
//! concluded. Marks are compared in memory alone.

use std::path::Path;
use std::sync::OnceLock;

use crate::files::device_of;
use crate::merge::private_folder;

/// Long enough for what macOS 27 writes, which is 11 bytes.
const LONGEST: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WriterMark {
    Of(Vec<u8>),
    /// The disk keeps marks, and this file has none.
    Nobodys,
    NotTold,
}

impl WriterMark {
    #[cfg(target_os = "macos")]
    #[must_use]
    pub fn on(file: &Path) -> Self {
        use rustix::io::Errno;
        if !crate::files::is_plain(file) {
            return Self::NotTold;
        }
        let mut mark = [0_u8; LONGEST];
        match rustix::fs::lgetxattr(file, "com.apple.provenance", &mut mark) {
            Ok(length) => mark
                .get(..length)
                .map_or(Self::NotTold, |mark| Self::Of(mark.to_vec())),
            Err(Errno::NOATTR) => Self::Nobodys,
            Err(_) => Self::NotTold,
        }
    }

    #[cfg(not(target_os = "macos"))]
    #[must_use]
    pub fn on(_: &Path) -> Self {
        Self::NotTold
    }
}

/// What Atlas and all it starts leave on a file.
#[derive(Debug)]
struct Ours {
    mark: Vec<u8>,
    device: Option<u64>,
}

#[derive(Default)]
pub(crate) struct LastWriters {
    /// `None` once it is known that Atlas leaves no mark.
    ours: OnceLock<Option<Ours>>,
}

impl LastWriters {
    /// Atlas writes one file below `beside`, to see its own mark.
    pub(crate) fn is_another(
        &self,
        beside: &Path,
        mark_on: fn(&Path) -> WriterMark,
        file: &Path,
    ) -> bool {
        if self.ours.get().is_none()
            && let Ok(folder) = private_folder(beside)
            && let Ok(written) = tempfile::NamedTempFile::new_in(folder.path())
        {
            let _ = self.ours.set(Ours::on(written.path(), mark_on));
        }
        let Some(Some(ours)) = self.ours.get() else {
            return false;
        };
        match mark_on(file) {
            WriterMark::Of(mark) => mark != ours.mark,
            // Another disk may keep no marks and not say so.
            WriterMark::Nobodys => ours.device.is_some() && device_of(file) == ours.device,
            WriterMark::NotTold => false,
        }
    }
}

impl Ours {
    fn on(written: &Path, mark_on: fn(&Path) -> WriterMark) -> Option<Self> {
        match mark_on(written) {
            WriterMark::Of(mark) => Some(Self {
                mark,
                device: device_of(written),
            }),
            WriterMark::Nobodys | WriterMark::NotTold => None,
        }
    }
}
