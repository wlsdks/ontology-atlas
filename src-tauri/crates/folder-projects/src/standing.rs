//! Whether the projects of a choice stand at their places, asked so that no disk holds the answer up.

use std::collections::HashMap;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use confined_files::{EntryKind, ProbeFolder};

use crate::asking::Asker;
use crate::look::Unopened;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Standing {
    There,
    Gone,
    /// Its disk gave no answer or is not attached, or it is only in the cloud.
    Unknown,
}

/// Whether a folder that `may_open` accepts stands at each of `places`, which belong to the choice in
/// `top`. Each may wait for its disk, all together no longer than `within`.
pub(crate) fn standing(
    places: impl IntoIterator<Item = PathBuf>,
    top: &Path,
    may_open: fn(&Path) -> bool,
    within: Option<Duration>,
) -> HashMap<PathBuf, Standing> {
    let mut asker = Asker::new(Arc::new(Unopened), Arc::default());
    let began = Instant::now();
    let ask = |place: PathBuf| {
        let left = within.map(|within| within.saturating_sub(began.elapsed()));
        let (at, own_top) = (place.clone(), top.to_path_buf());
        let answer = asker.ask_within(left, move |_: &Unopened| {
            match stands_at(&at, &own_top) {
                // As one of another spelling, or below a link.
                Standing::There if !may_open(&at) => Standing::Gone,
                stands => stands,
            }
        });
        (place, answer.unwrap_or(Standing::Unknown))
    };
    places.into_iter().map(ask).collect()
}

#[derive(PartialEq, Eq)]
enum Is {
    Folder,
    /// To open it would download it.
    FolderInTheCloud,
    Other,
}

/// What the name at `path` is itself, so a link to a folder is none.
fn what_is(path: &Path) -> std::io::Result<Is> {
    let (Some(above), Some(name)) = (path.parent(), path.file_name()) else {
        return ProbeFolder::open(path).map(|_| Is::Folder);
    };
    let (above, name) = (ProbeFolder::open(above)?, name.to_string_lossy());
    let facts = above.facts(&name)?.ok_or(ErrorKind::NotFound)?;
    Ok(match facts.kind {
        EntryKind::Directory if above.is_only_in_the_cloud(&name) => Is::FolderInTheCloud,
        EntryKind::Directory => Is::Folder,
        _ => Is::Other,
    })
}

/// A disk that is not attached takes the folders above with it, so a place is gone only where one that
/// holds the picked folder, or lies in it, still stands.
fn stands_at(place: &Path, top: &Path) -> Standing {
    match what_is(place) {
        Ok(Is::Folder) => Standing::There,
        Ok(Is::FolderInTheCloud) => Standing::Unknown,
        Ok(Is::Other) => Standing::Gone,
        Err(error) if error.kind() != ErrorKind::NotFound => Standing::Unknown,
        Err(_) => {
            let mut above = place.ancestors().skip(1);
            let left = above.find(|above| what_is(above).is_ok_and(|is| is != Is::Other));
            match left {
                Some(left) if left.starts_with(top) || top.starts_with(left) => Standing::Gone,
                _ => Standing::Unknown,
            }
        }
    }
}
