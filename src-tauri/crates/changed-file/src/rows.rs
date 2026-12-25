use atlas_contract::Count;

use crate::answer::{Change, Encoding, Line, LineEnd, LineText, Row, Shows};
use crate::patch::Run;
use crate::sides::Side;

/// A file of no more rows is told whole, and no more changed ones are told of any.
pub const MOST_ROWS: usize = 3_000;
/// The unchanged rows on each side of a change in a longer file.
pub const AROUND_A_CHANGE: usize = 3;
/// The most characters of one line; the rest is left out.
pub const LONGEST_LINE: usize = 2_000;

/// The two sides are not the ones Git compared.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Mismatch;

/// What became of each line of the two sides, by `runs`.
pub(crate) fn changes(before: &Side, after: &Side, runs: &[Run]) -> Result<Vec<Change>, Mismatch> {
    let (lines_before, lines_after) = (before.lines().count(), after.lines().count());
    let (mut was, mut is) = (0, 0);
    let mut changes = Vec::new();
    for run in runs {
        let kept = run.before.checked_sub(was).ok_or(Mismatch)?;
        if run.after.checked_sub(is) != Some(kept) || run.before > lines_before {
            return Err(Mismatch);
        }
        changes.extend(std::iter::repeat_n(Change::Same, kept));
        changes.extend(&run.lines);
        let [same, added, removed] = [Change::Same, Change::Added, Change::Removed]
            .map(|change| run.lines.iter().filter(|line| **line == change).count());
        was = run.before + same + removed;
        is = run.after + same + added;
    }
    let kept = lines_before.checked_sub(was).ok_or(Mismatch)?;
    if lines_after.checked_sub(is) != Some(kept) {
        return Err(Mismatch);
    }
    changes.extend(std::iter::repeat_n(Change::Same, kept));
    Ok(changes)
}

/// The rows of both sides. A line that is the same has to be so in the texts themselves, one that is
/// left out as well.
pub(crate) fn shown(before: &Side, after: &Side, changes: &[Change]) -> Result<Shows, Mismatch> {
    let count_of = |change| changes.iter().filter(|one| **one == change).count();
    let (added, removed) = (count_of(Change::Added), count_of(Change::Removed));
    let is_shown = are_shown(changes);
    let is_too_long = added + removed > MOST_ROWS;
    let (mut was, mut is) = ((1u32..).zip(before.lines()), (1u32..).zip(after.lines()));
    let mut rows = Vec::new();
    let mut left_out = 0;
    for (change, is_shown) in changes.iter().zip(is_shown) {
        let old = (*change != Change::Added).then(|| was.next().ok_or(Mismatch));
        let new = (*change != Change::Removed).then(|| is.next().ok_or(Mismatch));
        let (old, new) = (old.transpose()?, new.transpose()?);
        if let (Some((_, old)), Some((_, new))) = (old, new)
            && !is_same(old, new)
        {
            return Err(Mismatch);
        }
        if is_too_long {
            continue;
        }
        if !is_shown {
            left_out += 1;
            continue;
        }
        rows.extend(gap(std::mem::take(&mut left_out)));
        let (_, line) = new.or(old).ok_or(Mismatch)?;
        let numbers = (old.map(|(at, _)| at), new.map(|(at, _)| at));
        rows.push(row(*change, numbers, line));
    }
    if was.next().is_some() || is.next().is_some() {
        return Err(Mismatch);
    }
    if is_too_long {
        return Ok(Shows::TooManyLines {
            changed: count(added + removed),
            limit: count(MOST_ROWS),
        });
    }
    rows.extend(gap(left_out));
    let encoding = if before.is_utf8() && after.is_utf8() {
        Encoding::Utf8
    } else {
        Encoding::NotUtf8
    };
    Ok(Shows::Rows {
        rows,
        added: count(added),
        removed: count(removed),
        encoding,
    })
}

/// All rows of a short file, and of a longer one those near a change.
fn are_shown(changes: &[Change]) -> Vec<bool> {
    if changes.len() <= MOST_ROWS {
        return vec![true; changes.len()];
    }
    let mut are_shown = vec![false; changes.len()];
    let numbered = changes.iter().enumerate();
    for (at, _) in numbered.filter(|(_, change)| **change != Change::Same) {
        let near = at.saturating_sub(AROUND_A_CHANGE)..=at + AROUND_A_CHANGE;
        for at in near {
            if let Some(is_shown) = are_shown.get_mut(at) {
                *is_shown = true;
            }
        }
    }
    are_shown
}

fn count(of: usize) -> Count {
    Count::of(u64::try_from(of).unwrap_or(u64::MAX))
}

fn gap(rows: usize) -> Option<Row> {
    (rows > 0).then(|| Row::Gap { rows: count(rows) })
}

/// Where `core.autocrlf` or `eol` has Git write CRLF, it compares the line without the carriage return.
fn is_same(old: &[u8], new: &[u8]) -> bool {
    old == new
        || new
            .strip_suffix(b"\r\n")
            .is_some_and(|line| old.strip_suffix(b"\n") == Some(line))
}

fn row(change: Change, (before, after): (Option<u32>, Option<u32>), line: &[u8]) -> Row {
    let (line, end) = match line {
        [line @ .., b'\r', b'\n'] => (line, LineEnd::Crlf),
        [line @ .., b'\n'] => (line, LineEnd::Lf),
        line => (line, LineEnd::NoNewline),
    };
    let mut text = String::from_utf8_lossy(line).into_owned();
    if let Some(masked) = secret_text::without_secrets(&text) {
        text = masked;
    }
    let cut_at = text.char_indices().nth(LONGEST_LINE).map(|(at, _)| at);
    let cut = cut_at.map(|at| {
        let rest = text.split_off(at);
        text.shrink_to_fit();
        count(rest.chars().count())
    });
    Row::Line {
        line: Line {
            before,
            after,
            change,
            text: LineText(text),
            cut,
            end,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Change::{Added, Removed, Same};

    fn side(text: &str) -> Side {
        Side::of(text.as_bytes().to_vec())
    }

    /// Git compared another file than the one that was read.
    #[test]
    fn sides_that_git_did_not_compare_give_no_row() {
        let run = |before, after, lines: &[Change]| Run {
            before,
            after,
            lines: lines.to_vec(),
        };
        let (one, other) = (side("a\nb\n"), side("a\nc\n"));
        let runs = [run(1, 1, &[Removed, Added])];
        let right = changes(&one, &other, &runs).unwrap();
        assert_eq!(right, [Same, Removed, Added]);
        assert!(shown(&one, &other, &right).is_ok());

        let swapped = side("secret\nc\n");
        let same_shape = changes(&one, &swapped, &runs).unwrap();
        assert!(matches!(shown(&one, &swapped, &same_shape), Err(Mismatch)));
        for runs in [
            vec![],
            vec![run(1, 0, &[Removed])],
            vec![run(9, 9, &[Added])],
            vec![run(1, 1, &[Removed])],
        ] {
            let told = changes(&one, &side("a\nb\nc\nd\n"), &runs);
            assert_eq!(told, Err(Mismatch));
        }
    }

    #[test]
    fn a_debug_print_tells_lengths_and_no_text() {
        let text = side("hunter2\n");
        let shown = shown(&side(""), &text, &[Added]).unwrap();
        let printed = format!("{shown:?} {text:?}");
        assert!(!printed.contains("hunter2"), "{printed}");
        assert!(printed.contains("7 bytes"), "{printed}");
    }
}
