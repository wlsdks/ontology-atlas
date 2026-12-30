//! The folder a new project gets.

use std::path::{Path, PathBuf};

use granted_vault::{recent_repositories, vault_root_rejection};

use super::{Address, CannotMake, NewProjects};

pub(crate) const LONGEST_NAME: usize = 100;
/// Not in a folder's name on one of the systems Atlas runs on.
const NOT_IN_A_NAME: &str = "/\\:*?\"<>|";

/// What the person typed. It has no `Debug`, as an address may hold a password.
#[derive(Clone, PartialEq, Eq)]
pub(crate) enum Wanted {
    Clone(Address),
    Empty(String),
}

impl Wanted {
    pub(crate) fn clone_of(typed: &str) -> Result<Self, CannotMake> {
        let address = Address::of(typed).ok_or(CannotMake::NotAnAddress)?;
        Ok(Self::Clone(address))
    }

    fn name(&self) -> &str {
        match self {
            Self::Clone(address) => address.name(),
            Self::Empty(name) => name.trim(),
        }
    }
}

/// Where a new folder may stand, as the disk told it: the real place of what holds it. Another one means
/// that a link was turned since, and the folder would be made elsewhere than the person saw.
#[derive(PartialEq, Eq)]
pub(crate) struct FreePlace(PathBuf);

impl FreePlace {
    pub(crate) fn of(folder: &Path) -> Result<Self, CannotMake> {
        let place = folder.parent().ok_or(CannotMake::NoPlace)?;
        let real = confined_files::real_path(place).map_err(|_| CannotMake::NoPlace)?;
        if folder.symlink_metadata().is_ok() {
            return Err(CannotMake::Taken);
        }
        if is_in_a_repository(&real) {
            return Err(CannotMake::InsideRepository);
        }
        Ok(Self(real))
    }
}

impl NewProjects {
    /// The folder that holds the new one: where the person showed, else beside the project worked on last.
    pub(crate) fn place(&self) -> Option<PathBuf> {
        let picked = self.picked().filter(|place| place.is_dir());
        picked.or_else(|| {
            let recent = recent_repositories();
            // A linked worktree stands among others like it, and not among projects.
            let mut own = (recent.iter())
                .filter(|folder| folder.join(".git").is_dir())
                .filter_map(|folder| folder.parent());
            own.find_map(holds_projects)
        })
    }

    /// The folder the project would get. Nothing stands there yet.
    pub(crate) fn folder_for(&self, wanted: &Wanted) -> Result<PathBuf, CannotMake> {
        let name = wanted.name();
        // A repository may be called `.github`, but a person names no hidden folder.
        let is_hidden = name.starts_with('.') && matches!(wanted, Wanted::Empty(_));
        if is_hidden || !is_a_name(name) {
            return Err(CannotMake::BadName);
        }
        let place = self.place().ok_or(CannotMake::NoPlace)?;
        let folder = place.join(name);
        FreePlace::of(&folder).map(|_| folder)
    }
}

/// The real place of `folder` where projects may be made in it. The person's own folder may hold them,
/// though it may not be one.
pub(super) fn holds_projects(folder: &Path) -> Option<PathBuf> {
    let place = confined_files::real_path(folder).ok()?;
    let refused = vault_root_rejection(&place).filter(|why| *why != "home-directory");
    (place.is_dir() && refused.is_none()).then_some(place)
}

/// Asked of the disk and not of Git, since it is asked as the person types.
fn is_in_a_repository(place: &Path) -> bool {
    place
        .ancestors()
        .any(|folder| folder.join(".git").symlink_metadata().is_ok())
}

/// Whether a folder can have it on every system, and it neither is Git's own nor reads as an option.
fn is_a_name(name: &str) -> bool {
    let is_fit = |sign: char| !sign.is_control() && !NOT_IN_A_NAME.contains(sign);
    !name.is_empty()
        && name.chars().count() <= LONGEST_NAME
        && name.chars().all(is_fit)
        && !name.starts_with('-')
        && !name.eq_ignore_ascii_case(".git")
        && !name.ends_with(['.', ' '])
}
