use std::path::Path;

use atlas_contract::Act;
use confined_files::Place;

/// What a change holds until it ends. Two changes whose claims meet never run at once.
#[derive(Debug, Clone)]
pub struct Claim(Held);

#[derive(Debug, Clone)]
enum Held {
    Act(&'static str),
    Repository(Place),
    File(Place),
}

impl Claim {
    /// Another act may take it too, as one that puts back what this one removed.
    pub fn act<A: Act>() -> Self {
        Self(Held::Act(A::NAME))
    }

    /// The repository of `folder` with all its worktrees; `folder` lies in any of them.
    pub fn repository(folder: &Path) -> Self {
        Self(Held::Repository(Place::of_repository(folder)))
    }

    /// The file may not be there yet.
    pub fn file(path: &Path) -> Self {
        Self(Held::File(Place::of(path)))
    }

    pub(crate) fn meets(&self, other: &Self) -> bool {
        match (&self.0, &other.0) {
            (Held::Act(one), Held::Act(other)) => one == other,
            (Held::Repository(one), Held::Repository(other))
            | (Held::File(one), Held::File(other)) => one.is_same(other),
            _ => false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_claim_meets_its_own_kind_of_claim_on_one_place() {
        let folder = tempfile::tempdir().unwrap();
        let place = folder.path();
        let new = Claim::file(&place.join("new.md"));
        assert!(new.meets(&Claim::file(&place.join("New.md"))));
        assert!(!new.meets(&Claim::file(place)));
        assert!(Claim::repository(place).meets(&Claim::repository(place)));
        assert!(!Claim::file(place).meets(&Claim::repository(place)));
    }
}
