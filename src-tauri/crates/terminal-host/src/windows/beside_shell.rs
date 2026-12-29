//! Whether a program runs beside the person's shell in a plain terminal, asked before it is closed. What the
//! shell does in its own process, as a loop of PowerShell, nothing here can tell.

use std::path::PathBuf;

use machine_calls::process_key::{ProcessKey, StartTime};
use machine_calls::processes::Processes;

use crate::pseudo_terminal::AtlasSide;

/// What stood in the terminal as the person's first line went to it. All of it came from their startup files.
pub(crate) struct BeforeTheFirstLine(Vec<(u32, StartTime)>);

impl BeforeTheFirstLine {
    pub(crate) fn now(computer: &impl Processes, side: &AtlasSide, root: ProcessKey) -> Self {
        let there = programs_in(computer, side, root).into_iter();
        Self(there.filter_map(with_its_start).collect())
    }
}

/// One look: a yes may be a helper that a prompt runs at that moment. None when it cannot be told.
pub(crate) fn runs_beside_the_shell(
    _computer: &impl Processes,
    side: &AtlasSide,
    root: ProcessKey,
    before: Option<&BeforeTheFirstLine>,
) -> Option<bool> {
    let programs = side.job.programs().ok()?;
    let mut there = programs.iter().filter(|one| !one.is_apart);
    let was_before = |pid: u32| {
        let program = with_its_start(pid);
        before.is_some_and(|before| program.is_some_and(|one| before.0.contains(&one)))
    };
    Some(there.any(|one| one.pid != root.pid() && !was_before(one.pid)))
}

/// Windows tells nobody outside a console how it reads.
pub(crate) const fn awaits_a_line(_side: &AtlasSide, _root: ProcessKey) -> Option<bool> {
    None
}

/// The agent heads its terminal itself.
#[expect(clippy::unnecessary_wraps, reason = "a shell may have none in front")]
pub(crate) const fn put_in_front(
    _computer: &impl Processes,
    _side: &AtlasSide,
    root: ProcessKey,
) -> Option<ProcessKey> {
    Some(root)
}

pub(crate) fn programs_in(
    _computer: &impl Processes,
    side: &AtlasSide,
    _root: ProcessKey,
) -> Vec<u32> {
    let programs = side.job.programs().unwrap_or_default();
    let there = programs.into_iter().filter(|one| !one.is_apart);
    there.map(|one| one.pid).collect()
}

/// The program file of each.
pub(crate) fn files_in(
    _computer: &impl Processes,
    side: &AtlasSide,
    _root: ProcessKey,
) -> Vec<PathBuf> {
    let programs = side.job.programs().unwrap_or_default();
    let there = programs.into_iter().filter(|one| !one.is_apart);
    there.filter_map(|one| one.file).collect()
}

fn with_its_start(pid: u32) -> Option<(u32, StartTime)> {
    Some((pid, StartTime::of(pid).ok()?))
}
