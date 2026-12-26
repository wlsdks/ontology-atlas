//! Linux tells its processes through `/proc`: one folder a process, owned by its user.

use std::io;
use std::os::unix::fs::MetadataExt;
use std::path::PathBuf;

use crate::proc_stat;
use crate::process_key::{ProcessKey, StartTime};
use crate::processes::{ProcessRecord, SessionTerminal, Unlisted};
use crate::signal;

pub(crate) fn own_uid() -> u32 {
    rustix::process::getuid().as_raw()
}

pub(crate) fn process_ids() -> Result<Vec<u32>, Unlisted> {
    let entries = std::fs::read_dir("/proc").map_err(|_| Unlisted::Refused)?;
    Ok(entries
        .flatten()
        .filter_map(|entry| entry.file_name().to_str()?.parse().ok())
        .collect())
}

/// The record of `pid` while `uid` runs it.
pub(crate) fn record_of(pid: u32, uid: u32) -> Option<ProcessRecord> {
    let owner = std::fs::metadata(format!("/proc/{pid}")).ok()?.uid();
    if owner != uid {
        return None;
    }
    let line = stat_line(pid).ok()?;
    let stat = proc_stat::parse(&line).filter(|stat| !stat.has_ended)?;
    Some(ProcessRecord {
        key: ProcessKey::of_record(pid, StartTime::of_ticks(stat.start_ticks)),
        parent: stat.parent,
        uid: owner,
        name: stat.name.to_string(),
    })
}

pub(crate) fn executable(pid: u32) -> Option<PathBuf> {
    std::fs::read_link(format!("/proc/{pid}/exe")).ok()
}

pub(crate) fn working_folder(pid: u32) -> Option<PathBuf> {
    std::fs::read_link(format!("/proc/{pid}/cwd")).ok()
}

pub(crate) fn on_terminal(terminal: SessionTerminal) -> Vec<u32> {
    let is_on_it = |pid: &u32| {
        stat_line(*pid)
            .is_ok_and(|line| proc_stat::parse(&line).is_some_and(|stat| stat.is_on(terminal)))
    };
    let running = process_ids().unwrap_or_default();
    running.into_iter().filter(is_on_it).collect()
}

pub(crate) fn leads_session(pid: u32) -> bool {
    signal::pid(pid).is_ok_and(|pid| rustix::process::getsid(Some(pid)) == Ok(pid))
}

pub(crate) fn is_copy_of_its_parent(pid: u32) -> bool {
    stat_line(pid)
        .is_ok_and(|line| proc_stat::parse(&line).is_some_and(|stat| stat.has_started_no_program()))
}

/// A terminal starts its shell without `login` here.
pub(crate) const fn login_parent(_pid: u32) -> Option<u32> {
    None
}

/// The kernel cuts a program's name at 15 bytes, also inside a letter.
pub(crate) fn stat_line(pid: u32) -> io::Result<String> {
    let line = std::fs::read(format!("/proc/{pid}/stat"))?;
    Ok(String::from_utf8_lossy(&line).into_owned())
}
