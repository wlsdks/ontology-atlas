//! While a call waits for a look at the folder. The look reads a file early and lets the call go late, so what
//! somebody saves in between is in no look and was not written by the call.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::time::{Duration, Instant};

use confined_files::{FileStamp, now_nanoseconds};

use super::{CallKey, Folder};
use crate::files::stamp;
use crate::looks::DISK_LAGS_BY;

/// Of the calls that wait.
pub(super) struct Hold {
    /// The files that they name, as they stood when it began.
    named: BTreeMap<String, Option<FileStamp>>,
}

/// How a call was let go.
#[derive(Debug, Clone)]
pub(super) struct LetGo {
    /// By the clock of the disk, in nanoseconds since 1970. It wrote nothing before.
    pub(super) at: i128,
    /// Files that somebody else changed while it waited, where that is known. Of these nobody can say what the
    /// call wrote.
    pub(super) changed: BTreeSet<String>,
}

impl Hold {
    pub(super) fn begins<'a>(top: &Path, named: impl Iterator<Item = &'a String>) -> Self {
        let named = named.map(|name| (name.clone(), stamp(top, name)));
        Self {
            named: named.collect(),
        }
    }

    /// `calls` go on now, or went at `goes_at` where that is past.
    pub(super) fn ends(self, folder: &mut Folder, calls: &[CallKey], goes_at: Instant) {
        let Some(since) = &mut folder.since else {
            return;
        };
        let top = &folder.top;
        let named = self.named.into_iter();
        let named = named.filter(|(name, then)| stamp(top, name) != *then);
        let mut changed: BTreeSet<String> = named.map(|(name, _)| name).collect();
        changed.extend(since.look.iter().flat_map(|look| look.rewritten(top)));
        let is_late_by = Instant::now().saturating_duration_since(goes_at);
        let lies_back_by = is_late_by + Duration::from_millis(DISK_LAGS_BY.unsigned_abs());
        let lies_back_by = i128::try_from(lies_back_by.as_nanos()).unwrap_or(i128::MAX);
        let at = now_nanoseconds().saturating_sub(lies_back_by);
        for call in calls {
            let changed = changed.clone();
            since.let_go.insert(call.clone(), LetGo { at, changed });
        }
    }
}
