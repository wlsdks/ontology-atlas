//! A system Atlas has no way to ask for its processes: Windows tells no other process's working
//! folder through a supported call, so nothing is listed there.

use std::path::PathBuf;

use crate::processes::{ProcessRecord, SessionTerminal, Unlisted};

pub(crate) const fn own_uid() -> u32 {
    0
}

pub(crate) const fn process_ids() -> Result<Vec<u32>, Unlisted> {
    Err(Unlisted::NoSource)
}

pub(crate) const fn record_of(_pid: u32, _uid: u32) -> Option<ProcessRecord> {
    None
}

pub(crate) const fn executable(_pid: u32) -> Option<PathBuf> {
    None
}

pub(crate) const fn working_folder(_pid: u32) -> Option<PathBuf> {
    None
}

pub(crate) const fn on_terminal(_: SessionTerminal) -> Vec<u32> {
    Vec::new()
}

pub(crate) const fn login_parent(_pid: u32) -> Option<u32> {
    None
}

pub(crate) const fn is_copy_of_its_parent(_pid: u32) -> bool {
    false
}

pub(crate) const fn leads_session(_pid: u32) -> bool {
    false
}
