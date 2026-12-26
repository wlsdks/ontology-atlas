//! `/proc/<pid>/stat`: one line whose second field, the program's name in parentheses, may itself
//! hold spaces and parentheses, so the fields after it are counted from the last one.

use crate::processes::SessionTerminal;

/// `comm` is field 2, so the text after it starts at field 3.
const FIRST_FIELD_AFTER_NAME: usize = 3;
const PARENT_FIELD: usize = 4;
const SESSION_FIELD: usize = 6;
const TERMINAL_FIELD: usize = 7;
const FLAGS_FIELD: usize = 9;
const THREADS_FIELD: usize = 20;
const START_FIELD: usize = 22;

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct ProcStat<'a> {
    pub(crate) name: &'a str,
    /// It ended, and only waits for its parent to collect it.
    pub(crate) has_ended: bool,
    pub(crate) parent: u32,
    /// The process that started its session.
    pub(crate) session: u32,
    /// The number of its terminal as `stat` gives a device's, or 0 without one.
    pub(crate) terminal: u32,
    /// The kernel's `PF_` flags.
    pub(crate) flags: u32,
    /// Clock ticks from the start of the computer to the start of the process.
    pub(crate) start_ticks: u64,
}

pub(crate) fn parse(line: &str) -> Option<ProcStat<'_>> {
    let (before, after) = line.rsplit_once(')')?;
    let (_, name) = before.split_once('(')?;
    let mut fields = after.split_whitespace();
    let state = fields.next()?;
    let parent = fields.nth(PARENT_FIELD - FIRST_FIELD_AFTER_NAME - 1)?;
    let session = fields.nth(SESSION_FIELD - PARENT_FIELD - 1)?;
    let terminal: i32 = fields
        .nth(TERMINAL_FIELD - SESSION_FIELD - 1)?
        .parse()
        .ok()?;
    let flags = fields.nth(FLAGS_FIELD - TERMINAL_FIELD - 1)?;
    let threads: u32 = fields.nth(THREADS_FIELD - FLAGS_FIELD - 1)?.parse().ok()?;
    let start_ticks = fields.nth(START_FIELD - THREADS_FIELD - 1)?;
    Some(ProcStat {
        name,
        // One whose first thread alone ended reads the same but for its other threads.
        has_ended: matches!(state, "Z" | "X") && threads <= 1,
        parent: parent.parse().ok()?,
        session: session.parse().ok()?,
        // The kernel prints it signed, so a high minor number comes negative.
        terminal: terminal.cast_unsigned(),
        flags: flags.parse().ok()?,
        start_ticks: start_ticks.parse().ok()?,
    })
}

impl ProcStat<'_> {
    /// `PF_FORKNOEXEC` of `linux/sched.h`: forked, and no `exec` since.
    pub(crate) const fn has_started_no_program(&self) -> bool {
        const FORKED_ONLY: u32 = 0x40;
        self.flags & FORKED_ONLY != 0
    }

    /// A container counts its terminals from 0 as the computer does, so a number alone may name two. A
    /// terminal belongs to one session, and its number is told apart by that.
    pub(crate) const fn is_on(&self, terminal: SessionTerminal) -> bool {
        self.terminal == terminal.device && self.session == terminal.leader
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_with_parentheses_and_spaces_moves_no_field() {
        let line =
            "4242 (a) b (c) S 17 4242 4242 34817 -1 4194304 96 0 0 0 1 2 3 4 20 0 1 0 987654 2 3";
        assert_eq!(
            parse(line),
            Some(ProcStat {
                name: "a) b (c",
                has_ended: false,
                parent: 17,
                session: 4242,
                terminal: 34817,
                flags: 4_194_304,
                start_ticks: 987_654,
            })
        );
    }

    #[test]
    fn one_that_waits_to_be_collected_has_ended() {
        let line = "4242 (node) Z 17 4242 4242 0 -1 4 96 0 0 0 1 2 3 4 20 0 1 0 987654 0 0";
        assert!(parse(line).unwrap().has_ended);
        let runs_on = "4242 (node) Z 17 4242 4242 0 -1 4 96 0 0 0 1 2 3 4 20 0 3 0 987654 0 0";
        assert!(!parse(runs_on).unwrap().has_ended);
    }

    #[test]
    fn a_fork_that_started_no_program_is_told_by_its_flag_alone() {
        let flagged = |flags: u32| {
            format!("4242 (zsh) S 17 4242 4242 34817 -1 {flags} 96 0 0 0 1 2 3 4 20 0 1 0 9 2 3")
        };
        let has_started_none = |flags| parse(&flagged(flags)).unwrap().has_started_no_program();
        assert!(has_started_none(4_194_304 | 0x40));
        assert!(!has_started_none(4_194_304));
    }

    #[test]
    fn a_terminal_of_a_container_with_the_same_number_is_another() {
        let of_the_session = |session| {
            format!("4243 (sleep) S 17 4243 {session} 34816 4243 4 96 0 0 0 1 2 3 4 20 0 1 0 9 2 3")
        };
        let terminal = SessionTerminal {
            device: 34816,
            leader: 4242,
        };
        assert!(parse(&of_the_session(4242)).unwrap().is_on(terminal));
        assert!(!parse(&of_the_session(977)).unwrap().is_on(terminal));
    }

    #[test]
    fn a_line_cut_short_is_no_record() {
        assert_eq!(parse("4242 (node) S 17 4242"), None);
        assert_eq!(parse("4242 node S 17"), None);
    }
}
