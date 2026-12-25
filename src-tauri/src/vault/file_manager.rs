//! A folder shown in Finder, Explorer or a Linux file manager. The way to it stands above the vault, so
//! the root names it at launch; which folder may be shown is decided here, before it is asked.

use std::path::Path;
use std::sync::OnceLock;

/// How this system shows a folder. A path given to either passed the vault's own checks.
pub(crate) struct FileManager {
    pub(crate) open: fn(&Path) -> Result<(), String>,
    /// Shows the folder selected in the one that holds it.
    pub(crate) select: fn(&Path) -> Result<(), String>,
}

static FILE_MANAGER: OnceLock<FileManager> = OnceLock::new();

pub(super) fn initialize(file_manager: FileManager) {
    let _ = FILE_MANAGER.set(file_manager);
}

pub(super) fn open(folder: &Path) -> Result<(), String> {
    (of_the_launch()?.open)(folder)
}

pub(super) fn select(folder: &Path) -> Result<(), String> {
    (of_the_launch()?.select)(folder)
}

fn of_the_launch() -> Result<&'static FileManager, String> {
    FILE_MANAGER.get().ok_or_else(|| {
        log::error!("a folder is to be shown before the launch named the file manager");
        "the file manager is not set".into()
    })
}
