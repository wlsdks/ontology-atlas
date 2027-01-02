//! Whether a program runs beside the person's shell in a plain terminal, asked before it is closed.
//!
//! The kernel lists the processes of this one terminal, and only those are looked at: when each
//! started, and which file the first one runs. No name, argument or folder is read, and no other
//! process.

use std::path::PathBuf;

use machine_calls::process_key::{ProcessKey, StartTime};
use machine_calls::processes::{Processes, SessionTerminal};
use rustix::termios::{InputModes, LocalModes};

use crate::pseudo_terminal::AtlasSide;

/// What stood in the terminal as the person's first line went to it. All of it came from their
/// startup files, so none of it is a program they started.
pub(crate) struct BeforeTheFirstLine {
    shell: Option<PathBuf>,
    beside: Vec<(u32, StartTime)>,
}

/// The same for the next Atlas: the shell's file, and the number and the start of each program.
pub(crate) type KeptBefore = (Option<PathBuf>, Vec<(u32, u64)>);

impl BeforeTheFirstLine {
    pub(crate) fn kept(&self) -> KeptBefore {
        let beside = self.beside.iter();
        let beside = beside.map(|(pid, started)| (*pid, started.in_its_own_unit()));
        (self.shell.clone(), beside.collect())
    }

    /// One that ended meanwhile has gone with its number.
    pub(crate) fn of_an_earlier_atlas((shell, beside): KeptBefore) -> Self {
        let still_run = beside.into_iter().filter_map(|kept| {
            let found = ProcessKey::found_again(kept).ok()?;
            Some((found.pid(), found.started()))
        });
        Self {
            shell,
            beside: still_run.collect(),
        }
    }

    pub(crate) fn now(computer: &impl Processes, side: &AtlasSide, root: ProcessKey) -> Self {
        let there = computer.on_terminal(terminal_of(side, root)).into_iter();
        Self {
            shell: computer.executable(root.pid()),
            beside: there.filter_map(with_its_start).collect(),
        }
    }
}

/// One look: a yes may be a helper that a prompt runs at that moment. None when it cannot be told.
pub(crate) fn runs_beside_the_shell(
    computer: &impl Processes,
    side: &AtlasSide,
    root: ProcessKey,
    before: Option<&BeforeTheFirstLine>,
) -> Option<bool> {
    let foreground = in_front(side)?;
    let settings = rustix::termios::tcgetattr(&side.file).ok()?;
    let there = computer.on_terminal(terminal_of(side, root));
    if !there.contains(&root.pid()) {
        return None;
    }
    if foreground != root.pid() {
        return Some(true);
    }
    let Some(before) = before else {
        return Some(false);
    };
    // One whose start is not told, as another user's under `sudo`, counts.
    let was_before =
        |pid: u32| with_its_start(pid).is_some_and(|program| before.beside.contains(&program));
    let came_since = |pid: &u32| *pid != root.pid() && !was_before(*pid);
    if there.iter().any(came_since) {
        return Some(true);
    }
    // After `exec` another program has the shell's number.
    let is_the_shell = before.shell.is_some() && computer.executable(root.pid()) == before.shell;
    // A shell that waits for a line edits it itself. One that does not may be in a loop of its own.
    let edits_a_line = !settings.local_modes.contains(LocalModes::ICANON);
    (is_the_shell && edits_a_line).then_some(false)
}

/// Whether the shell itself is in front and edits its line, so that what is typed becomes a command. A question
/// of a startup file may read one key without an echo too, but it leaves Enter as every terminal has it, while a
/// line editor tells it from the key for a new line: bash and fish take it as it is, zsh swaps the two.
pub(crate) fn awaits_a_line(side: &AtlasSide, root: ProcessKey) -> Option<bool> {
    let foreground = in_front(side)?;
    let settings = rustix::termios::tcgetattr(&side.file).ok()?;
    let reads_keys = !settings
        .local_modes
        .intersects(LocalModes::ICANON | LocalModes::ECHO);
    let enter = settings.input_modes & (InputModes::ICRNL | InputModes::INLCR);
    Some(foreground == root.pid() && reads_keys && enter != InputModes::ICRNL)
}

/// The program that the shell `root` put in front of itself. `None` as well for a shell that stays there and
/// runs its programs in its own place.
pub(crate) fn put_in_front(
    computer: &impl Processes,
    side: &AtlasSide,
    root: ProcessKey,
) -> Option<ProcessKey> {
    let program = in_front(side).filter(|leader| *leader != root.pid())?;
    let listed = computer.own().ok()?;
    let mut started = listed.iter().filter(|one| one.parent == root.pid());
    let found = started.find(|one| one.key.pid() == program)?.key;
    // Read again: the number may have gone to another one before the list was made.
    (in_front(side) == Some(program)).then_some(found)
}

/// Of a group of programs, the one that leads it.
fn in_front(side: &AtlasSide) -> Option<u32> {
    let group = rustix::termios::tcgetpgrp(&side.file).ok()?;
    u32::try_from(group.as_raw_nonzero().get()).ok()
}

pub(crate) fn programs_in(
    computer: &impl Processes,
    side: &AtlasSide,
    root: ProcessKey,
) -> Vec<u32> {
    computer.on_terminal(terminal_of(side, root))
}

/// The program file of each.
pub(crate) fn files_in(
    computer: &impl Processes,
    side: &AtlasSide,
    root: ProcessKey,
) -> Vec<PathBuf> {
    let programs = programs_in(computer, side, root).into_iter();
    programs
        .filter_map(|pid| computer.executable(pid))
        .collect()
}

const fn terminal_of(side: &AtlasSide, root: ProcessKey) -> SessionTerminal {
    SessionTerminal {
        device: side.device,
        leader: root.pid(),
    }
}

fn with_its_start(pid: u32) -> Option<(u32, StartTime)> {
    Some((pid, StartTime::of(pid).ok()?))
}
