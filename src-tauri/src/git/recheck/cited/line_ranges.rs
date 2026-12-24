//! Lines of a file followed through a diff: where they stand after it, how many of them it changed,
//! and the part of it that shows them. Nothing here runs Git.

/// One run of changed lines, as a hunk header of a diff without context names it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Change {
    old_start: usize,
    old_len: usize,
    new_start: usize,
    new_len: usize,
}

/// A cite that a rewrite carried to a whole file is not sent whole.
const PATCH_LINES_MAX: usize = 2_000;

/// The first and the last line, counted from 1.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct LineRange {
    pub(super) start: usize,
    pub(super) end: usize,
}

impl LineRange {
    pub(super) fn new(start: usize, end: usize) -> Option<Self> {
        (start > 0 && start <= end).then_some(Self { start, end })
    }

    pub(super) const fn len(self) -> usize {
        self.end - self.start + 1
    }

    const fn holds(self, line: usize) -> bool {
        self.start <= line && line <= self.end
    }

    pub(super) const fn touches(self, other: Self) -> bool {
        self.start <= other.end.saturating_add(1) && other.start <= self.end.saturating_add(1)
    }

    pub(super) fn joined(self, other: Self) -> Self {
        Self {
            start: self.start.min(other.start),
            end: self.end.max(other.end),
        }
    }

    /// Where these lines stand after `changes`, those that took a line's place counted for it;
    /// `None` when nothing stands there. `changes` are in the file's order. O(changes).
    pub(super) fn carried_over(self, changes: &[Change]) -> Option<Self> {
        let mut shift = 0_isize;
        let (mut start, mut end) = (None, None);
        for change in changes {
            let first = change.first_old();
            let after = first + change.old_len;
            if self.start < first {
                start.get_or_insert(self.start.checked_add_signed(shift)?);
            } else if self.start < after {
                start.get_or_insert_with(|| change.first_new());
            }
            if self.end < first {
                end.get_or_insert(self.end.checked_add_signed(shift)?);
            } else if self.end < after {
                end.get_or_insert((change.first_new() + change.new_len).checked_sub(1)?);
            }
            shift += change.new_len.cast_signed() - change.old_len.cast_signed();
        }
        let start = start.or_else(|| self.start.checked_add_signed(shift))?;
        let end = end.or_else(|| self.end.checked_add_signed(shift))?;
        Self::new(start, end)
    }

    /// How many of these lines `changes` took away, and how many it wrote between them in place of
    /// none. O(changes).
    pub(super) fn changed_by(self, changes: &[Change]) -> (usize, usize) {
        changes.iter().fold((0, 0), |(changed, added), change| {
            if change.old_len == 0 {
                let is_between = self.start <= change.old_start && change.old_start < self.end;
                return (changed, added + if is_between { change.new_len } else { 0 });
            }
            let last = change.old_start + change.old_len - 1;
            let shared = (last.min(self.end) + 1).saturating_sub(change.old_start.max(self.start));
            (changed + shared, added)
        })
    }
}

impl Change {
    /// A header with no old line names the line before the new ones.
    const fn first_old(self) -> usize {
        if self.old_len == 0 {
            self.old_start + 1
        } else {
            self.old_start
        }
    }

    const fn first_new(self) -> usize {
        if self.new_len == 0 {
            self.new_start + 1
        } else {
            self.new_start
        }
    }

    /// `@@ -a,b +c,d @@`, where a length of one is left out.
    fn of_header(line: &str) -> Option<Self> {
        let (old, rest) = line.strip_prefix("@@ -")?.split_once(" +")?;
        let (new, _) = rest.split_once(" @@")?;
        let side = |text: &str| -> Option<(usize, usize)> {
            match text.split_once(',') {
                Some((start, len)) => Some((start.parse().ok()?, len.parse().ok()?)),
                None => Some((text.parse().ok()?, 1)),
            }
        };
        let ((old_start, old_len), (new_start, new_len)) = (side(old)?, side(new)?);
        Some(Self {
            old_start,
            old_len,
            new_start,
            new_len,
        })
    }
}

/// The hunks of one file's diff.
pub(super) fn changes_of(diff: &str) -> Vec<Change> {
    diff.lines().filter_map(Change::of_header).collect()
}

/// The part of a whole-file diff that shows `lines` of the old file and what stands in their place,
/// as one hunk; `None` for a diff without a hunk, or one that `is_cut` before those lines end.
/// O(lines of the diff).
pub(super) fn clip_patch(diff: &str, lines: LineRange, is_cut: bool) -> Option<String> {
    let mut text = diff.lines();
    let whole = text.by_ref().find_map(Change::of_header)?;
    let (mut old, mut new) = (whole.first_old(), whole.first_new());
    let mut kept = String::new();
    let mut from = None;
    let (mut old_len, mut new_len) = (0, 0);
    // Lines written after a removed one took its place.
    let mut replaces = false;
    let mut is_whole = !is_cut;
    for line in text {
        let (is_old, is_new) = match line.as_bytes().first() {
            Some(b'-') => (true, false),
            Some(b'+') => (false, true),
            Some(b'\\') => continue,
            _ => (true, true),
        };
        let shown = if is_old {
            replaces = !is_new && lines.holds(old);
            lines.holds(old)
        } else {
            replaces || (lines.start < old && old <= lines.end)
        };
        if shown {
            from.get_or_insert((old, new));
            kept.push_str(line);
            kept.push('\n');
            old_len += usize::from(is_old);
            new_len += usize::from(is_new);
        }
        old += usize::from(is_old);
        new += usize::from(is_new);
        let is_full = old_len + new_len >= PATCH_LINES_MAX;
        if is_full || (old > lines.end && !replaces) {
            is_whole = true;
            break;
        }
    }
    let (old_start, new_start) = from.filter(|_| is_whole)?;
    let old_start = if old_len == 0 {
        old_start - 1
    } else {
        old_start
    };
    let new_start = if new_len == 0 {
        new_start - 1
    } else {
        new_start
    };
    Some(format!(
        "@@ -{old_start},{old_len} +{new_start},{new_len} @@\n{kept}"
    ))
}

/// `lines` of a file that did not change, as one hunk that changes nothing. O(lines of the text).
pub(super) fn kept_patch(text: &str, lines: LineRange) -> Option<String> {
    let kept: String = text
        .lines()
        .skip(lines.start - 1)
        .take(lines.len().min(PATCH_LINES_MAX))
        .flat_map(|line| [" ", line, "\n"])
        .collect();
    let (start, count) = (lines.start, kept.lines().count());
    (count > 0).then(|| format!("@@ -{start},{count} +{start},{count} @@\n{kept}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn range(start: usize, end: usize) -> LineRange {
        LineRange::new(start, end).unwrap()
    }

    fn changes(headers: &[&str]) -> Vec<Change> {
        let read: Vec<_> = headers
            .iter()
            .filter_map(|line| Change::of_header(line))
            .collect();
        assert_eq!(read.len(), headers.len());
        read
    }

    #[test]
    fn lines_move_with_what_was_written_or_taken_away_above_them() {
        let above = changes(&["@@ -2,0 +3,4 @@", "@@ -5 +9,0 @@"]);
        assert_eq!(range(10, 20).carried_over(&above), Some(range(13, 23)));
        assert_eq!(range(1, 2).carried_over(&above), Some(range(1, 2)));
    }

    #[test]
    fn lines_that_were_rewritten_are_followed_to_what_took_their_place() {
        let rewritten = changes(&["@@ -10,3 +10,6 @@"]);
        assert_eq!(range(10, 12).carried_over(&rewritten), Some(range(10, 15)));
        assert_eq!(range(8, 11).carried_over(&rewritten), Some(range(8, 15)));
        assert_eq!(range(11, 20).carried_over(&rewritten), Some(range(10, 23)));
        let gone = changes(&["@@ -10,3 +9,0 @@"]);
        assert_eq!(range(10, 12).carried_over(&gone), None);
        assert_eq!(range(9, 13).carried_over(&gone), Some(range(9, 10)));
    }

    #[test]
    fn only_the_cited_lines_are_counted() {
        let far_and_near = changes(&["@@ -1,5 +1,9 @@", "@@ -20,4 +24,1 @@", "@@ -30,0 +31,2 @@"]);
        assert_eq!(range(22, 40).changed_by(&far_and_near), (2, 2));
        assert_eq!(range(6, 19).changed_by(&far_and_near), (0, 0));
        // Written after the last cited line, so outside of them.
        assert_eq!(range(25, 30).changed_by(&far_and_near), (0, 0));
    }

    #[test]
    fn unchanged_lines_are_a_patch_that_changes_nothing() {
        assert_eq!(
            kept_patch("one\ntwo\nthree\n", range(2, 9)).as_deref(),
            Some("@@ -2,2 +2,2 @@\n two\n three\n")
        );
        assert_eq!(kept_patch("one\n", range(2, 3)), None);
    }

    #[test]
    fn a_patch_of_very_many_lines_is_cut_with_its_header_true() {
        let text = "a\n".repeat(PATCH_LINES_MAX + 9);
        let all = range(1, PATCH_LINES_MAX + 9);
        let lines = |patch: Option<String>| patch.unwrap().lines().count();
        assert_eq!(lines(kept_patch(&text, all)), PATCH_LINES_MAX + 1);
        let removed = format!(
            "@@ -1,{0} +0,0 @@\n{1}",
            all.len(),
            "-a\n".repeat(all.len())
        );
        let cut = clip_patch(&removed, all, false).unwrap();
        assert!(cut.starts_with(&format!("@@ -1,{PATCH_LINES_MAX} +0,0 @@")));
        assert_eq!(lines(Some(cut)), PATCH_LINES_MAX + 1);
    }

    const WHOLE: &str = "diff --git a/pay.ts b/pay.ts\n@@ -1,6 +1,7 @@\n one\n two\n-three\n+3\n+and a half\n four\n five\n six\n";

    #[test]
    fn a_diff_that_ends_within_the_cited_lines_shows_none_of_them() {
        assert!(clip_patch(WHOLE, range(2, 4), true).is_some());
        assert_eq!(clip_patch(WHOLE, range(4, 9), true), None);
    }

    #[test]
    fn a_patch_is_cut_to_the_cited_lines_and_what_replaced_them() {
        assert_eq!(
            clip_patch(WHOLE, range(2, 4), false).as_deref(),
            Some("@@ -2,3 +2,4 @@\n two\n-three\n+3\n+and a half\n four\n")
        );
        assert_eq!(
            clip_patch(WHOLE, range(3, 3), false).as_deref(),
            Some("@@ -3,1 +3,2 @@\n-three\n+3\n+and a half\n")
        );
        assert_eq!(
            clip_patch(WHOLE, range(5, 6), false).as_deref(),
            Some("@@ -5,2 +6,2 @@\n five\n six\n")
        );
        assert_eq!(clip_patch("", range(1, 2), false), None);
    }

    #[test]
    fn a_deleted_file_shows_the_lines_that_are_gone() {
        let gone = "@@ -1,3 +0,0 @@\n-one\n-two\n-three\n";
        assert_eq!(
            clip_patch(gone, range(2, 3), false).as_deref(),
            Some("@@ -2,2 +0,0 @@\n-two\n-three\n")
        );
    }
}
