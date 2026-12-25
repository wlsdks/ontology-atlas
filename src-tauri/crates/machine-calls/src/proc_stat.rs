//! `/proc/<pid>/stat`: one line whose second field, the program's name in parentheses, may itself
//! hold spaces and parentheses, so the fields after it are counted from the last one.

/// `comm` is field 2, so the text after it starts at field 3.
const FIRST_FIELD_AFTER_NAME: usize = 3;
const PARENT_FIELD: usize = 4;
const TERMINAL_FIELD: usize = 7;
const START_FIELD: usize = 22;

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct ProcStat<'a> {
    pub(crate) name: &'a str,
    /// It ended, and only waits for its parent to collect it.
    pub(crate) has_ended: bool,
    pub(crate) parent: u32,
    /// The number of its terminal as `stat` gives a device's, or 0 without one.
    pub(crate) terminal: u32,
    /// Clock ticks from the start of the computer to the start of the process.
    pub(crate) start_ticks: u64,
}

pub(crate) fn parse(line: &str) -> Option<ProcStat<'_>> {
    let (before, after) = line.rsplit_once(')')?;
    let (_, name) = before.split_once('(')?;
    let mut fields = after.split_whitespace();
    let state = fields.next()?;
    let parent = fields.nth(PARENT_FIELD - FIRST_FIELD_AFTER_NAME - 1)?;
    let terminal: i32 = fields
        .nth(TERMINAL_FIELD - PARENT_FIELD - 1)?
        .parse()
        .ok()?;
    let start_ticks = fields.nth(START_FIELD - TERMINAL_FIELD - 1)?;
    Some(ProcStat {
        name,
        has_ended: matches!(state, "Z" | "X"),
        parent: parent.parse().ok()?,
        // The kernel prints it signed, so a high minor number comes negative.
        terminal: terminal.cast_unsigned(),
        start_ticks: start_ticks.parse().ok()?,
    })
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
                terminal: 34817,
                start_ticks: 987_654,
            })
        );
    }

    #[test]
    fn one_that_waits_to_be_collected_has_ended() {
        let line = "4242 (node) Z 17 4242 4242 0 -1 4 96 0 0 0 1 2 3 4 20 0 1 0 987654 0 0";
        assert!(parse(line).unwrap().has_ended);
    }

    #[test]
    fn a_line_cut_short_is_no_record() {
        assert_eq!(parse("4242 (node) S 17 4242"), None);
        assert_eq!(parse("4242 node S 17"), None);
    }
}
