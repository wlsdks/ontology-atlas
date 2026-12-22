//! The system's Trash, where a file goes that no commit and no memory of Atlas keeps.
//!
//! macOS only: elsewhere [`Trash::is_here`] says no and the page offers to show the file in its
//! folder. What the system does (macOS 27.3, on a disk image with a Trash of its own):
//! - each volume has its own Trash, so a file on another disk stays on it, and the answer says where;
//! - a name that is there already gets the time added;
//! - a link goes itself and its end stays;
//! - a locked file and one in a folder that may not be written are refused with a sentence in the
//!   person's language, and stand as they did.

use std::path::{Path, PathBuf};

pub(crate) trait Trash {
    /// Whether this system has one that Atlas can use.
    fn is_here(&self) -> bool;
    /// Moves `file` there and answers its new place, or `None` when the system does not tell it.
    /// Refused, the file stands where it stood.
    fn take(&self, file: &Path) -> Result<Option<PathBuf>, String>;
}

pub(crate) struct SystemTrash;

#[cfg(target_os = "macos")]
impl Trash for SystemTrash {
    fn is_here(&self) -> bool {
        true
    }

    fn take(&self, file: &Path) -> Result<Option<PathBuf>, String> {
        move_to_trash(file)
    }
}

#[cfg(target_os = "macos")]
fn move_to_trash(file: &Path) -> Result<Option<PathBuf>, String> {
    use objc2_foundation::{NSFileManager, NSString, NSURL};
    let path = file.to_str().ok_or("its name is not text")?;
    // A thread of the blocking pool has no pool of its own for what the system hands out.
    objc2::rc::autoreleasepool(|_| {
        let url = NSURL::fileURLWithPath_isDirectory(&NSString::from_str(path), false);
        let mut place = None;
        NSFileManager::defaultManager()
            .trashItemAtURL_resultingItemURL_error(&url, Some(&mut place))
            .map_err(|error| error.localizedDescription().to_string())?;
        let place = place.and_then(|place| place.path());
        Ok(place.map(|place| PathBuf::from(place.to_string())))
    })
}

#[cfg(not(target_os = "macos"))]
impl Trash for SystemTrash {
    fn is_here(&self) -> bool {
        false
    }

    fn take(&self, _file: &Path) -> Result<Option<PathBuf>, String> {
        Err("this system's Trash is not used".into())
    }
}

/// The Trash of this computer; in a test the one it installed, and never the person's.
pub(crate) fn of_this_computer() -> Box<dyn Trash> {
    #[cfg(not(test))]
    return Box::new(SystemTrash);
    #[cfg(test)]
    stand_in::installed()
}

/// Selects `place`, where [`Trash::take`] put a file, in the file manager. A Trash emptied since is
/// an error.
#[cfg(target_os = "macos")]
pub(crate) fn show(place: &Path) -> Result<(), String> {
    let mut open = std::process::Command::new("/usr/bin/open");
    let status = open.arg("-R").arg(place).status();
    match status {
        Ok(status) if status.success() => Ok(()),
        Ok(status) => Err(super::reveal_failure(format!("open exited with {status}"))),
        Err(error) => Err(super::reveal_failure(error.to_string())),
    }
}

#[cfg(not(target_os = "macos"))]
pub(crate) fn show(place: &Path) -> Result<(), String> {
    super::reveal_in_file_manager(place)
}

/// A Trash that a test controls, for its own thread.
#[cfg(test)]
pub(crate) mod stand_in {
    use std::cell::RefCell;
    use std::path::{Path, PathBuf};

    use super::Trash;

    #[derive(Clone)]
    pub(crate) enum StandIn {
        /// A folder that files are moved to.
        Folder(PathBuf),
        /// One that does not tell where they are.
        Silent(PathBuf),
        Refuses,
        /// As on a system without one.
        Missing,
    }

    thread_local! { static INSTALLED: RefCell<StandIn> = const { RefCell::new(StandIn::Refuses) }; }

    /// Until another is installed.
    pub(crate) fn install(trash: StandIn) {
        INSTALLED.set(trash);
    }

    pub(super) fn installed() -> Box<dyn Trash> {
        Box::new(INSTALLED.with_borrow(Clone::clone))
    }

    impl Trash for StandIn {
        fn is_here(&self) -> bool {
            !matches!(self, Self::Missing)
        }

        fn take(&self, file: &Path) -> Result<Option<PathBuf>, String> {
            let (Self::Folder(folder) | Self::Silent(folder)) = self else {
                return Err("the Trash refuses".into());
            };
            std::fs::create_dir_all(folder).unwrap();
            let place = folder.join(file.file_name().unwrap());
            assert!(!place.exists(), "one name at a time in this Trash");
            std::fs::rename(file, &place).map_err(|error| error.to_string())?;
            Ok(matches!(self, Self::Folder(_)).then_some(place))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The one call of the real Trash that a test may make: nothing can be moved there by it.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_file_that_is_not_there_is_refused_with_the_systems_sentence() {
        let folder = crate::test_folder::TestFolder::new("trash-nothing");
        let refused = SystemTrash.take(&folder.join("nothing.txt")).unwrap_err();
        assert!(refused.contains("nothing.txt"), "{refused}");
        assert!(SystemTrash.is_here());
    }

    #[cfg(not(target_os = "macos"))]
    #[test]
    fn a_system_whose_trash_is_not_used_leaves_the_file() {
        let folder = crate::test_folder::TestFolder::new("trash-none");
        let file = folder.join("a.txt");
        std::fs::write(&file, "one\n").unwrap();
        assert!(!SystemTrash.is_here());
        assert!(SystemTrash.take(&file).is_err());
        assert!(file.exists());
    }

    #[test]
    fn a_test_that_installs_none_reaches_no_trash() {
        let folder = crate::test_folder::TestFolder::new("trash-test");
        let file = folder.join("a.txt");
        std::fs::write(&file, "one\n").unwrap();
        assert!(of_this_computer().take(&file).is_err());
        assert!(file.exists());
    }
}
