//! Whether new folders can be made in a folder a person picked. It is asked each time, as what stands
//! there may be another by then.

use std::path::{Path, PathBuf};

use confined_files::{EntryKind, ProbeFolder, may_be_written_in, real_path};

use crate::project::repository_that_takes_in;
use crate::tasks::Settings;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Stands {
    Usable,
    /// It is gone, on a disk that is not there, a link now, kept in the cloud alone, or not to be
    /// written in.
    Gone,
    /// It lies in this repository, which does not ignore it, or in this folder of Git's own.
    InsideAnother(PathBuf),
}

pub(crate) fn stands(place: &Path, settings: &Settings) -> Stands {
    if !is_itself(place) {
        return Stands::Gone;
    }
    let mut around = place.ancestors();
    around
        .find(|folder| is_of_git(folder))
        .map(Path::to_path_buf)
        .or_else(|| repository_that_takes_in(place, None, settings))
        .map_or(Stands::Usable, Stands::InsideAnother)
}

/// Whether Git would take the folder for a repository itself, bare or not. It is told by what is in it,
/// as the hardened Git reads no bare one it was not pointed at.
fn is_of_git(folder: &Path) -> bool {
    ProbeFolder::open(folder).is_ok_and(|folder| {
        ["HEAD", "objects", "refs"]
            .iter()
            .all(|part| matches!(folder.facts(part), Ok(Some(_))))
    })
}

/// The picked folder itself is there, reached through no link, and may be written in. A folder that
/// is missing is never made: its disk may only be away.
pub(crate) fn is_itself(place: &Path) -> bool {
    let Some((above, name)) = place.parent().zip(place.file_name()) else {
        return false;
    };
    let Some(name) = name.to_str() else {
        return false;
    };
    let facts = ProbeFolder::open(above).and_then(|above| above.facts(name));
    // Asked before it is opened, since that downloads it.
    let is_a_folder_here = matches!(facts, Ok(Some(facts))
        if facts.kind == EntryKind::Directory && !facts.is_only_in_the_cloud);
    is_a_folder_here && real_path(place).is_ok_and(|real| real == place) && may_be_written_in(place)
}
