use std::path::{Path, PathBuf};

use atlas_contract::Act;
use confined_files::real_path;

/// What a press holds until it ends. Two presses that hold an equal claim never run at once.
#[derive(Debug, PartialEq, Eq)]
pub struct Claim(Held);

#[derive(Debug, PartialEq, Eq)]
enum Held {
    Act(&'static str),
    Repository(PathBuf),
    File(PathBuf),
}

impl Claim {
    /// Another act may take it too, as one that puts back what this one removed.
    pub fn act<A: Act>() -> Self {
        Self(Held::Act(A::NAME))
    }

    /// `top` is the folder of the repository's main worktree, however it is spelled.
    pub fn repository(top: &Path) -> Self {
        Self(Held::Repository(one_spelling(top)))
    }

    /// The file may not be there yet.
    pub fn file(path: &Path) -> Self {
        Self(Held::File(one_spelling(path)))
    }
}

fn one_spelling(path: &Path) -> PathBuf {
    let in_its_folder = || {
        let folder = real_path(path.parent()?).ok()?;
        Some(folder.join(path.file_name()?))
    };
    real_path(path)
        .ok()
        .or_else(in_its_folder)
        .unwrap_or_else(|| path.to_path_buf())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_place_has_one_claim_however_it_is_spelled() {
        let folder = tempfile::tempdir().unwrap();
        let place = folder.path();
        let roundabout = place.join("..").join(place.file_name().unwrap());
        assert_eq!(Claim::repository(place), Claim::repository(&roundabout));
        assert_eq!(
            Claim::file(&place.join("new.md")),
            Claim::file(&roundabout.join("new.md")),
            "a file that is not there yet"
        );
        assert_ne!(Claim::file(place), Claim::repository(place));
    }
}
