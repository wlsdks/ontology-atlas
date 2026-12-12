//! The places of one file both sides changed, from Git's two line diffs against the text before
//! both. The grouping is the one of Git's merge (`xdl_merge`): changes that overlap or touch are one
//! place. Lines both sides end up with at the edges of a place are trimmed, as Git's `zdiff3`
//! markers do, so a place shows only what differs.

use crate::payload::{ConflictHunk, ConflictPlace};

/// Lines of each text of a place that leave Rust. The page shows eight, and the rest on a press.
pub const LINES_PER_TEXT: usize = 40;
/// Places of a file that carry their lines; the rest are line numbers.
pub const PLACES_PER_FILE: usize = 20;
/// One line of minified code can be a megabyte; past this it ends in an ellipsis.
const CHARS_PER_LINE: usize = 500;

/// One run of lines a side replaced. Lines count from 0.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Change {
    pub(crate) before: usize,
    pub(crate) before_lines: usize,
    pub(crate) side: usize,
    pub(crate) side_lines: usize,
}

impl Change {
    /// `@@ -<line>,<count> +<line>,<count> @@` of a diff without context lines. A count of zero
    /// names the line the change comes after.
    pub(crate) fn from_header(header: &str) -> Option<Self> {
        let mut words = header.strip_prefix("@@ ")?.split(' ');
        let range = |word: &str, sign: char| {
            let range = word.strip_prefix(sign)?;
            let (line, count) = range.split_once(',').unwrap_or((range, "1"));
            let (line, count): (usize, usize) = (line.parse().ok()?, count.parse().ok()?);
            Some((
                if count == 0 {
                    line
                } else {
                    line.checked_sub(1)?
                },
                count,
            ))
        };
        let (before, before_lines) = range(words.next()?, '-')?;
        let (side, side_lines) = range(words.next()?, '+')?;
        Some(Self {
            before,
            before_lines,
            side,
            side_lines,
        })
    }

    fn before_end(self) -> usize {
        self.before + self.before_lines
    }
}

/// A run of lines: where it starts and how many.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Span {
    start: usize,
    lines: usize,
}

impl Span {
    fn new(start: usize, end: usize) -> Self {
        Self {
            start,
            lines: end.saturating_sub(start),
        }
    }

    fn end(self) -> usize {
        self.start + self.lines
    }

    fn of<'t, 'l>(self, text: &'t [&'l [u8]]) -> &'t [&'l [u8]] {
        text.get(self.start..self.end()).unwrap_or_default()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ChangedBy {
    A,
    B,
    Both,
}

/// One group of touching changes, in each of the three texts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Group {
    by: ChangedBy,
    before: Span,
    a: Span,
    b: Span,
}

/// Lines with their line ends, so a missing last line end is a difference, as it is to Git.
pub(crate) fn lines_of(text: &[u8]) -> Vec<&[u8]> {
    text.split_inclusive(|byte| *byte == b'\n').collect()
}

/// Adds `group`, or widens the last one when the two touch on either side.
fn add(groups: &mut Vec<Group>, group: Group) {
    match groups.last_mut() {
        Some(last) if group.a.start <= last.a.end() || group.b.start <= last.b.end() => {
            if last.by != group.by {
                last.by = ChangedBy::Both;
            }
            last.before = Span::new(last.before.start, group.before.end());
            last.a = Span::new(last.a.start, group.a.end());
            last.b = Span::new(last.b.start, group.b.end());
        }
        _ => groups.push(group),
    }
}

/// The places both sides changed. O(changes), and O(lines) of a place to trim it.
fn places(
    before_lines: usize,
    a: &[&[u8]],
    b: &[&[u8]],
    changes_a: &[Change],
    changes_b: &[Change],
) -> Vec<Group> {
    let mut groups: Vec<Group> = Vec::new();
    let (mut next_a, mut next_b) = (changes_a.iter().peekable(), changes_b.iter().peekable());
    // The lines `change` replaced, counted on the other side, whose next change is `next`. Its
    // start may lie before the first line when a place already took in what came before it.
    let on_side = |change: &Change, next: Option<&Change>, side_lines: usize| {
        let shifted = |line: usize| match next {
            Some(next) => (line + next.side).saturating_sub(next.before),
            None => (line + side_lines).saturating_sub(before_lines),
        };
        Span::new(shifted(change.before), shifted(change.before_end()))
    };
    while next_a.peek().is_some() || next_b.peek().is_some() {
        let (one, two) = (next_a.peek().copied(), next_b.peek().copied());
        match (one, two) {
            (Some(one), two) if two.is_none_or(|two| one.before_end() < two.before) => {
                add(
                    &mut groups,
                    Group {
                        by: ChangedBy::A,
                        before: Span::new(one.before, one.before_end()),
                        a: Span::new(one.side, one.side + one.side_lines),
                        b: on_side(one, two, b.len()),
                    },
                );
                next_a.next();
            }
            (one, Some(two)) if one.is_none_or(|one| two.before_end() < one.before) => {
                add(
                    &mut groups,
                    Group {
                        by: ChangedBy::B,
                        before: Span::new(two.before, two.before_end()),
                        a: on_side(two, one, a.len()),
                        b: Span::new(two.side, two.side + two.side_lines),
                    },
                );
                next_b.next();
            }
            (Some(one), Some(two)) => {
                let text_a = Span::new(one.side, one.side + one.side_lines);
                let text_b = Span::new(two.side, two.side + two.side_lines);
                let start = one.before.min(two.before);
                let end = one.before_end().max(two.before_end());
                // One change made on both sides is trimmed away whole.
                add(
                    &mut groups,
                    Group {
                        by: ChangedBy::Both,
                        before: Span::new(start, end),
                        a: Span::new(
                            one.side.saturating_sub(one.before - start),
                            text_a.end() + (end - one.before_end()),
                        ),
                        b: Span::new(
                            two.side.saturating_sub(two.before - start),
                            text_b.end() + (end - two.before_end()),
                        ),
                    },
                );
                if one.before_end() >= two.before_end() {
                    next_b.next();
                }
                if two.before_end() >= one.before_end() {
                    next_a.next();
                }
            }
            _ => break,
        }
    }
    groups
        .into_iter()
        .filter(|group| group.by == ChangedBy::Both)
        .filter_map(|group| trimmed(group, a, b))
        .collect()
}

/// `group` without the lines both sides share at its edges; `None` when they share them all.
fn trimmed(mut group: Group, a: &[&[u8]], b: &[&[u8]]) -> Option<Group> {
    let (text_a, text_b) = (group.a.of(a), group.b.of(b));
    let start = text_a
        .iter()
        .zip(text_b)
        .take_while(|(one, two)| one == two)
        .count();
    let left = text_a.len().min(text_b.len()) - start;
    let end = text_a
        .iter()
        .rev()
        .zip(text_b.iter().rev())
        .take(left)
        .take_while(|(one, two)| one == two)
        .count();
    group.a = Span::new(group.a.start + start, group.a.end() - end);
    group.b = Span::new(group.b.start + start, group.b.end() - end);
    (group.a.lines > 0 || group.b.lines > 0).then_some(group)
}

/// The places with their first lines, and the line numbers of those past [`PLACES_PER_FILE`].
pub(crate) fn hunks(
    before: &[u8],
    a: &[u8],
    b: &[u8],
    changes_a: &[Change],
    changes_b: &[Change],
) -> (Vec<ConflictHunk>, Vec<ConflictPlace>) {
    let (before, a, b) = (lines_of(before), lines_of(a), lines_of(b));
    let found = places(before.len(), &a, &b, changes_a, changes_b);
    let shown = found.iter().take(PLACES_PER_FILE).map(|place| {
        let (text_a, more_a) = excerpt(place.a.of(&a));
        let (text_b, more_b) = excerpt(place.b.of(&b));
        let (text_before, more_before) = excerpt(place.before.of(&before));
        ConflictHunk {
            line_a: place.a.start + 1,
            line_b: place.b.start + 1,
            a: text_a,
            b: text_b,
            before: text_before,
            more_a,
            more_b,
            more_before,
        }
    });
    let rest = found
        .iter()
        .skip(PLACES_PER_FILE)
        .map(|place| ConflictPlace {
            line_a: place.a.start + 1,
            line_b: place.b.start + 1,
        });
    (shown.collect(), rest.collect())
}

fn excerpt(lines: &[&[u8]]) -> (Vec<String>, usize) {
    let shown = lines
        .iter()
        .take(LINES_PER_TEXT)
        .map(|line| {
            let line = line.strip_suffix(b"\n").unwrap_or(line);
            let line = line.strip_suffix(b"\r").unwrap_or(line);
            cut(&String::from_utf8_lossy(line), CHARS_PER_LINE)
        })
        .collect();
    (shown, lines.len().saturating_sub(LINES_PER_TEXT))
}

/// `text` whole, or its first `limit` characters and an ellipsis.
pub(crate) fn cut(text: &str, limit: usize) -> String {
    match text.char_indices().nth(limit) {
        Some((end, _)) => format!("{}…", text.get(..end).unwrap_or_default()),
        None => text.to_string(),
    }
}
