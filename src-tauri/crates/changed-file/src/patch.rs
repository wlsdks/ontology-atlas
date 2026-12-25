//! Which lines a patch of Git adds, removes and keeps. Its text is read here and stays here: Git read
//! the disk by itself, and what it found there nobody checked.

use crate::answer::Change;

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Patch {
    Binary,
    /// In the order of the file; none where both sides are the same.
    Runs(Vec<Run>),
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Run {
    /// How many lines of each side stand before it.
    pub(crate) before: usize,
    pub(crate) after: usize,
    pub(crate) lines: Vec<Change>,
}

/// One side of `@@ -3,2 +3,4 @@`.
#[derive(Clone, Copy)]
struct Range {
    skipped: usize,
    count: usize,
}

impl Patch {
    /// `None` for what is no patch of one file.
    pub(crate) fn parsed(printed: &[u8]) -> Option<Self> {
        let mut runs: Vec<Run> = Vec::new();
        let (mut before, mut after) = (0, 0);
        for line in printed.split_inclusive(|byte| *byte == b'\n') {
            if before == 0 && after == 0 {
                if line.starts_with(b"Binary files ") && runs.is_empty() {
                    return Some(Self::Binary);
                }
                if let Some(ranges) = line.strip_prefix(b"@@ -") {
                    let (was, is) = ranges_of(ranges)?;
                    (before, after) = (was.count, is.count);
                    runs.push(Run {
                        before: was.skipped,
                        after: is.skipped,
                        lines: Vec::with_capacity(before + after),
                    });
                }
                continue;
            }
            let kind = match line {
                [b'+', ..] => Change::Added,
                [b'-', ..] => Change::Removed,
                // A setting of the person's leaves the space out before an empty line.
                [b' ', ..] | b"\n" => Change::Same,
                [b'\\', ..] => continue,
                _ => return None,
            };
            if kind != Change::Added {
                before = before.checked_sub(1)?;
            }
            if kind != Change::Removed {
                after = after.checked_sub(1)?;
            }
            runs.last_mut()?.lines.push(kind);
        }
        (before == 0 && after == 0).then_some(Self::Runs(runs))
    }
}

fn ranges_of(ranges: &[u8]) -> Option<(Range, Range)> {
    let end = ranges.windows(3).position(|part| part == b" @@")?;
    let ranges = std::str::from_utf8(ranges.get(..end)?).ok()?;
    let (before, after) = ranges.split_once(" +")?;
    Some((Range::of(before)?, Range::of(after)?))
}

impl Range {
    fn of(written: &str) -> Option<Self> {
        let (first, count) = written.split_once(',').unwrap_or((written, "1"));
        let (first, count): (usize, usize) = (first.parse().ok()?, count.parse().ok()?);
        // Of a side without a line it names the line before.
        let skipped = if count == 0 {
            first
        } else {
            first.checked_sub(1)?
        };
        Some(Self { skipped, count })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Change::{Added, Removed, Same};

    #[test]
    fn a_patch_gives_places_and_kinds_and_none_of_its_text() {
        let printed = b"diff --git a/a b/a\n--- a/a\n+++ b/a\n\
            @@ -2,3 +2,2 @@ a line of the file\n one\n-@@ -9 +9 @@\n\n\
            @@ -9,0 +9 @@\n+Binary files \n\\ No newline at end of file\n";
        let runs = vec![
            Run {
                before: 1,
                after: 1,
                lines: vec![Same, Removed, Same],
            },
            Run {
                before: 9,
                after: 8,
                lines: vec![Added],
            },
        ];
        assert_eq!(Patch::parsed(printed), Some(Patch::Runs(runs)));
        assert_eq!(Patch::parsed(b""), Some(Patch::Runs(Vec::new())));
        let binary = b"diff --git a/a b/a\nBinary files a/a and b/a differ\n";
        assert_eq!(Patch::parsed(binary), Some(Patch::Binary));
    }

    #[test]
    fn a_patch_that_ends_early_or_is_none_is_refused() {
        for printed in ["@@ -1,2 +1 @@\n-one\n", "@@ -1 +1 @@\nodd\n", "@@ -x @@\n"] {
            assert_eq!(Patch::parsed(printed.as_bytes()), None, "{printed}");
        }
    }
}
