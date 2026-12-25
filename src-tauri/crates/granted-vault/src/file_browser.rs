//! A folder shown in Finder, Explorer or a Linux file manager, and a file opened as text. The way to it stands above the vault, so
//! the root names it at launch; which folder may be shown is decided here, before it is asked.

use std::path::Path;
use std::sync::OnceLock;

/// How this system shows a folder. A path given to either passed the vault's own checks.
pub struct FileBrowser {
    pub open: fn(&Path) -> Result<(), String>,
    /// Shows the folder selected in the one that holds it.
    pub select: fn(&Path) -> Result<(), String>,
    /// Opens a file in the program this computer opens text with, and never runs it.
    pub open_as_text: fn(&Path) -> Result<(), String>,
}

static FILE_BROWSER: OnceLock<FileBrowser> = OnceLock::new();

pub(super) fn initialize(file_browser: FileBrowser) {
    if FILE_BROWSER.set(file_browser).is_err() {
        log::error!("a second launch names a file manager: the first one stays");
    }
}

pub(super) fn open(folder: &Path) -> Result<(), String> {
    (of_the_launch()?.open)(folder)
}

pub fn select(folder: &Path) -> Result<(), String> {
    (of_the_launch()?.select)(folder)
}

pub fn open_as_text(file: &Path) -> Result<(), String> {
    (of_the_launch()?.open_as_text)(file)
}

fn of_the_launch() -> Result<&'static FileBrowser, String> {
    FILE_BROWSER.get().ok_or_else(|| {
        log::error!("a folder is to be shown before the launch named the file manager");
        "the file manager is not set".into()
    })
}
