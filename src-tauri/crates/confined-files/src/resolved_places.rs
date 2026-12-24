//! Where each path a [`crate::DiskSource`] was asked about really is, kept for the life of that
//! source.
//!
//! A call asks the same questions of one path several times (is it there, what kind is it, may it
//! be read) and a path that is not there is resolved by walking up to the nearest folder that is.
//! Each of those is a `realpath` per name along the way, which is the dearest thing the call does
//! to the disk. A source is made for one call, so the answers are kept no longer than the call.

//!
//! A folder asked about more than twice is listed once, and its names then answer for the files in
//! it without a question to the disk. Only a sure answer is taken from a listing: a regular file
//! under exactly the name asked, or a plain name that nothing there could be another spelling of.
//! A link, a folder, and a name that differs in letter case or in the form of its accents are
//! resolved on the disk as before.

use std::collections::{HashMap, HashSet};
use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};

use crate::source_access::Refusal;

/// Answers kept at most. A call over a repository this large still resolves every path; only the
/// paths after the limit are resolved again each time they are asked about.
const MAX_KEPT: usize = 16 * 1024;

/// The nearest place that is there for a path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct NearestPlace {
    /// The place with every link resolved.
    pub real: PathBuf,
    /// Whether it is the path asked about, not a folder above it.
    pub is_the_path: bool,
    /// Whether a listing of its folder showed a regular file there.
    pub is_listed_file: bool,
}

pub(crate) type Resolution = Result<NearestPlace, Refusal>;

/// Questions about one folder before it is listed: a call that reads one file lists nothing.
const ASKS_BEFORE_LISTING: u32 = 2;

/// Bytes of the longest name a folder holds. The disk refuses a longer one, where a listing would
/// say that nothing is there.
const LONGEST_NAME: usize = 255;

/// What a listing says of one name.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Listed {
    RegularFile,
    NotThere,
    /// Only the disk can say.
    Unsure,
}

/// The names one folder held when it was listed.
#[derive(Debug, Default)]
pub(crate) struct ListedNames {
    /// Each name, and whether it is a regular file and no link.
    names: HashMap<OsString, bool>,
    /// The names in small letters, to find another spelling of one.
    small: HashSet<String>,
    /// A name outside ASCII may equal another in ways only the disk knows.
    has_other_letters: bool,
}

impl ListedNames {
    pub fn add(&mut self, name: OsString, is_regular_file: bool) {
        match name.to_str().filter(|name| name.is_ascii()) {
            Some(plain) => {
                self.small.insert(plain.to_ascii_lowercase());
            }
            None => self.has_other_letters = true,
        }
        self.names.insert(name, is_regular_file);
    }

    pub fn find(&self, name: &OsStr) -> Listed {
        match self.names.get(name) {
            Some(true) => return Listed::RegularFile,
            Some(false) => return Listed::Unsure,
            None => {}
        }
        let is_sure = name.to_str().is_some_and(|name| {
            name.is_ascii()
                && name.len() <= LONGEST_NAME
                && !self.has_other_letters
                && !self.small.contains(&name.to_ascii_lowercase())
        });
        if is_sure {
            Listed::NotThere
        } else {
            Listed::Unsure
        }
    }
}

enum FolderAsked {
    Times(u32),
    Listed(Arc<ListedNames>),
}

/// What is known of a folder's names.
pub(crate) enum FolderNames {
    Known(Arc<ListedNames>),
    WorthListing,
    TooFewAsks,
}

#[derive(Default)]
pub(crate) struct ResolvedPlaces {
    kept: Mutex<HashMap<PathBuf, Resolution>>,
    folders: Mutex<HashMap<PathBuf, FolderAsked>>,
}

impl ResolvedPlaces {
    pub fn recall(&self, path: &Path) -> Option<Resolution> {
        self.kept
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(path)
            .cloned()
    }

    pub fn remember(&self, path: &Path, resolution: &Resolution) {
        let mut kept = self.kept.lock().unwrap_or_else(PoisonError::into_inner);
        if kept.len() < MAX_KEPT {
            kept.insert(path.to_path_buf(), resolution.clone());
        }
    }

    /// The names in `folder`, counting this question.
    pub fn names_in(&self, folder: &Path) -> FolderNames {
        let mut folders = self.folders.lock().unwrap_or_else(PoisonError::into_inner);
        match folders.get_mut(folder) {
            Some(FolderAsked::Listed(names)) => FolderNames::Known(Arc::clone(names)),
            Some(FolderAsked::Times(times)) => {
                *times += 1;
                if *times > ASKS_BEFORE_LISTING {
                    FolderNames::WorthListing
                } else {
                    FolderNames::TooFewAsks
                }
            }
            None => {
                if folders.len() < MAX_KEPT {
                    folders.insert(folder.to_path_buf(), FolderAsked::Times(1));
                }
                FolderNames::TooFewAsks
            }
        }
    }

    pub fn keep_names(&self, folder: &Path, names: Arc<ListedNames>) {
        let mut folders = self.folders.lock().unwrap_or_else(PoisonError::into_inner);
        if folders.len() < MAX_KEPT || folders.contains_key(folder) {
            folders.insert(folder.to_path_buf(), FolderAsked::Listed(names));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_listing_answers_only_what_no_other_spelling_could_change() {
        let mut names = ListedNames::default();
        names.add("Cart.ts".into(), true);
        names.add("alias.ts".into(), false);
        let find = |name: &str| names.find(OsStr::new(name));
        assert_eq!(find("Cart.ts"), Listed::RegularFile);
        assert_eq!(find("cart.ts"), Listed::Unsure, "another letter case");
        assert_eq!(find("alias.ts"), Listed::Unsure, "a link or a folder");
        assert_eq!(find("other.ts"), Listed::NotThere);
        assert_eq!(
            find("caf\u{e9}.ts"),
            Listed::Unsure,
            "another form of accents"
        );

        names.add("cafe\u{301}.ts".into(), true);
        assert_eq!(names.find(OsStr::new("other.ts")), Listed::Unsure);
    }

    #[test]
    fn a_folder_is_worth_listing_from_the_third_question() {
        let places = ResolvedPlaces::default();
        let folder = Path::new("/r/src");
        assert!(matches!(places.names_in(folder), FolderNames::TooFewAsks));
        assert!(matches!(places.names_in(folder), FolderNames::TooFewAsks));
        assert!(matches!(places.names_in(folder), FolderNames::WorthListing));
        places.keep_names(folder, Arc::default());
        assert!(matches!(places.names_in(folder), FolderNames::Known(_)));
    }
}
