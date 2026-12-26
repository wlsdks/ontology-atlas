//! What a patch of Codex leaves in each file it names, worked out as Codex applies it (`rust-v0.180.0`,
//! `codex-rs/apply-patch`), but for one thing: Codex also finds a place whose spaces or quotes are spelled
//! otherwise, and what it leaves there is not guessed at here.

use std::collections::BTreeMap;

use crate::calls::{FileLeft, Over, TextOf};

const BEGINS: &str = "*** Begin Patch";
const ENDS: &str = "*** End Patch";
const ADDS: &str = "*** Add File: ";
const DELETES: &str = "*** Delete File: ";
const UPDATES: &str = "*** Update File: ";
const MOVES: &str = "*** Move to: ";
const ENDS_THE_FILE: &str = "*** End of File";
const PLACE: &str = "@@";

#[derive(Debug, PartialEq, Eq)]
enum Part<'a> {
    Adds {
        file: &'a str,
        text: String,
    },
    Deletes {
        file: &'a str,
    },
    Updates {
        file: &'a str,
        moves_to: Option<&'a str>,
        changes: Vec<Change<'a>>,
    },
}

/// Lines that follow each other in the file.
#[derive(Debug, Default, PartialEq, Eq)]
struct Change<'a> {
    /// A line somewhere above them.
    below: Option<&'a str>,
    lines: Vec<Line<'a>>,
    is_at_the_end: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Line<'a> {
    Stays(&'a str),
    Goes(&'a str),
    Comes(&'a str),
}

/// What each file holds once the patch is applied, with `now` for what one holds before. `None` where it cannot
/// be told which files those are.
pub(super) fn leaves(patch: &str, now: &dyn Fn(&str) -> TextOf) -> Option<Vec<FileLeft>> {
    let mut left = Left::default();
    for part in parts(patch)? {
        match part {
            Part::Adds { file, text } => {
                left.leaves(file, TextOf::Text(text), Over::WhateverStood);
            }
            Part::Deletes { file } => left.leaves(file, TextOf::NoFile, Over::WhateverStood),
            Part::Updates {
                file,
                moves_to,
                changes,
            } => {
                let stands = left.0.get(file).map(|(text, _)| text.clone());
                let text = match stands.unwrap_or_else(|| now(file)) {
                    TextOf::Text(text) => changed(&text, &changes).map(TextOf::Text),
                    TextOf::NoFile | TextOf::NotKnown => None,
                };
                let text = text.unwrap_or(TextOf::NotKnown);
                match moves_to {
                    None => left.leaves(file, text, Over::WhatItRead),
                    Some(to) if to == file => {
                        left.leaves(file, TextOf::NotKnown, Over::WhateverStood);
                    }
                    Some(to) => {
                        left.leaves(to, text, Over::WhateverStood);
                        left.leaves(file, TextOf::NoFile, Over::WentTo(to.to_owned()));
                    }
                }
            }
        }
    }
    let left = left.0.into_iter();
    let left = left.map(|(file, (leaves, over))| FileLeft { file, leaves, over });
    Some(left.collect())
}

#[derive(Default)]
struct Left(BTreeMap<String, (TextOf, Over)>);

impl Left {
    /// The first part that touches a file is the one that wrote over what stood there.
    fn leaves(&mut self, file: &str, text: TextOf, over: Over) {
        let first = self.0.remove(file).map(|(_, over)| over);
        let over = match (first, over) {
            (None | Some(Over::WhatItRead), over @ Over::WentTo(_)) => over,
            (first, over) => first.unwrap_or(over),
        };
        self.0.insert(file.to_owned(), (text, over));
    }
}

/// `None` for a form this does not know to the letter: Codex may read a file's name in it.
fn parts(patch: &str) -> Option<Vec<Part<'_>>> {
    let mut lines = patch
        .split('\n')
        .map(|line| line.strip_suffix('\r').unwrap_or(line));
    if lines.next() != Some(BEGINS) {
        return None;
    }
    let mut parts = Vec::new();
    for line in lines.by_ref() {
        let marked = line.trim_end();
        if marked == ENDS {
            let is_over = lines.all(|line| line.trim().is_empty());
            let is_whole = parts.iter().all(is_whole);
            return (is_over && is_whole && !parts.is_empty()).then_some(parts);
        }
        if let Some(file) = marked.strip_prefix(ADDS) {
            let text = String::new();
            parts.push(Part::Adds { file, text });
        } else if let Some(file) = marked.strip_prefix(DELETES) {
            parts.push(Part::Deletes { file });
        } else if let Some(file) = marked.strip_prefix(UPDATES) {
            parts.push(Part::Updates {
                file,
                moves_to: None,
                changes: Vec::new(),
            });
        } else {
            parts.last_mut()?.goes_on(line)?;
        }
    }
    None
}

fn is_whole(part: &Part<'_>) -> bool {
    match part {
        Part::Adds { .. } | Part::Deletes { .. } => true,
        Part::Updates {
            moves_to, changes, ..
        } => {
            (moves_to.is_some() || !changes.is_empty())
                && changes.iter().all(|change| !change.lines.is_empty())
        }
    }
}

impl<'a> Part<'a> {
    fn goes_on(&mut self, line: &'a str) -> Option<()> {
        match self {
            Self::Adds { text, .. } => {
                text.push_str(line.strip_prefix('+')?);
                text.push('\n');
            }
            Self::Deletes { .. } => return None,
            Self::Updates {
                moves_to, changes, ..
            } => {
                let marked = line.trim_end();
                if let Some(to) = marked.strip_prefix(MOVES) {
                    let is_first = moves_to.is_none() && changes.is_empty();
                    *moves_to = Some(is_first.then_some(to)?);
                } else if marked == ENDS_THE_FILE {
                    changes.last_mut()?.is_at_the_end = true;
                } else if let Some(place) = marked.strip_prefix(PLACE) {
                    let below = match place {
                        "" => None,
                        place => Some(place.strip_prefix(' ')?),
                    };
                    changes.push(Change {
                        below,
                        ..Change::default()
                    });
                } else {
                    let is_over = changes.last().is_some_and(|change| change.is_at_the_end);
                    if is_over && marked.is_empty() {
                        return Some(());
                    }
                    let line = Line::of(line).filter(|_| !is_over)?;
                    if changes.is_empty() {
                        changes.push(Change::default());
                    }
                    changes.last_mut()?.lines.push(line);
                }
            }
        }
        Some(())
    }
}

impl<'a> Line<'a> {
    fn of(line: &'a str) -> Option<Self> {
        // It may be a mark that Codex knows by another spelling.
        if line.trim_start().starts_with("*** ") {
            return None;
        }
        let Some(kind) = line.chars().next() else {
            return Some(Self::Stays(""));
        };
        let text = line.get(1..)?;
        match kind {
            ' ' => Some(Self::Stays(text)),
            '-' => Some(Self::Goes(text)),
            '+' => Some(Self::Comes(text)),
            _ => None,
        }
    }

    const fn stood(self) -> Option<&'a str> {
        match self {
            Self::Stays(text) | Self::Goes(text) => Some(text),
            Self::Comes(_) => None,
        }
    }
}

/// `None` where one of them has no place that reads the same to the letter.
fn changed(text: &str, changes: &[Change<'_>]) -> Option<String> {
    let lines: Vec<&str> = text.split_inclusive('\n').collect();
    let words: Vec<&str> = lines.iter().map(|line| without_its_end(line)).collect();
    if words.iter().any(|line| line.contains('\r')) {
        return None;
    }
    let line_end = match lines.first() {
        Some(line) if line.ends_with("\r\n") => "\r\n",
        _ => "\n",
    };
    let mut after = String::with_capacity(text.len());
    let ended = |line: &str| {
        let is_ended = line.ends_with('\n');
        format!("{line}{}", if is_ended { "" } else { line_end })
    };
    // Up to which line of the file `after` has all, and from which the next place is looked for.
    let (mut told, mut from) = (0, 0);
    let mut comes_last = String::new();
    for change in changes {
        if let Some(line) = change.below {
            from += words.get(from..)?.iter().position(|word| *word == line)? + 1;
        }
        let stood: Vec<&str> = change
            .lines
            .iter()
            .filter_map(|line| line.stood())
            .collect();
        if stood.is_empty() {
            for line in &change.lines {
                if let Line::Comes(line) = line {
                    comes_last.push_str(line);
                    comes_last.push_str(line_end);
                }
            }
            continue;
        }
        let last = words.len().checked_sub(stood.len())?;
        let first = if change.is_at_the_end {
            last.max(from)
        } else {
            from
        };
        let place =
            (first..=last).find(|place| words.get(*place..place + stood.len()) == Some(&stood))?;
        for line in lines.get(told..place)? {
            after.push_str(&ended(line));
        }
        let mut at = place;
        for line in &change.lines {
            match line {
                Line::Stays(_) => {
                    after.push_str(&ended(lines.get(at)?));
                    at += 1;
                }
                Line::Goes(_) => at += 1,
                Line::Comes(line) => {
                    after.push_str(line);
                    after.push_str(line_end);
                }
            }
        }
        (told, from) = (at, at);
    }
    for line in lines.get(told..)? {
        after.push_str(&ended(line));
    }
    Some(after + &comes_last)
}

fn without_its_end(line: &str) -> &str {
    let line = line.strip_suffix('\n').unwrap_or(line);
    line.strip_suffix('\r').unwrap_or(line)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(text: &str) -> TextOf {
        TextOf::Text(text.to_owned())
    }

    fn left(body: &str, now: &TextOf) -> Option<Vec<FileLeft>> {
        leaves(&format!("*** Begin Patch\n{body}\n*** End Patch"), &|_| {
            now.clone()
        })
    }

    fn updated(changes: &str, now: &str) -> TextOf {
        let left = left(&format!("*** Update File: a.md\n{changes}"), &text(now)).unwrap();
        let [one] = &left[..] else { panic!("one file") };
        assert_eq!((&*one.file, &one.over), ("a.md", &Over::WhatItRead));
        one.leaves.clone()
    }

    /// The expected texts are worked out by hand from `file_update.rs` and `text_file.rs`.
    #[test]
    fn a_change_leaves_what_codex_leaves() {
        for (changes, now, after) in [
            ("@@\n a\n-b\n+x\n+y\n c", "a\nb\nc\nd\n", "a\nx\ny\nc\nd\n"),
            // The first place that reads the same, below the line that is named.
            (
                "@@ two\n-b\n+x",
                "one\nb\ntwo\nb\nb\n",
                "one\nb\ntwo\nx\nb\n",
            ),
            ("@@\n-b\n+x\n@@\n-b\n+y", "b\nb\nb\n", "x\ny\nb\n"),
            ("@@\n-b\n+x\n*** End of File", "b\na\nb\n", "b\na\nx\n"),
            // What has no place comes behind all, and the last line gets its end.
            ("@@\n+x", "a\nb", "a\nb\nx\n"),
            ("-b\n+x", "a\nb", "a\nx\n"),
            ("@@\n a\n\n-b", "a\n\nb\n", "a\n\n"),
            ("@@\n-b\n+x", "a\r\nb\r\nc\n", "a\r\nx\r\nc\n"),
        ] {
            assert_eq!(updated(changes, now), text(after), "{changes:?} in {now:?}");
        }
    }

    #[test]
    fn a_place_that_codex_finds_by_likeness_is_not_worked_out() {
        for (changes, now) in [
            ("@@\n-b\n+x", "a\n  b\n"),
            ("@@ two\n-b\n+x", "two \nb\n"),
            ("@@\n-\"b\"\n+x", "“b”\n"),
            ("@@\n-b\n-\n+x", "a\nb\n"),
            ("@@\n-b\n+x\n*** End of File", "b\na\n"),
            ("@@\n-c\n+x\n@@\n-b\n+y", "b\nc\n"),
            ("@@\n-b\n+x", "a\rb\n"),
        ] {
            assert_eq!(
                updated(changes, now),
                TextOf::NotKnown,
                "{changes:?} in {now:?}"
            );
        }
        let update = "*** Update File: a.md\n-b\n+x";
        for now in [TextOf::NoFile, TextOf::NotKnown] {
            assert_eq!(left(update, &now).unwrap()[0].leaves, TextOf::NotKnown);
        }
    }

    #[test]
    fn each_file_of_a_patch_is_told_with_what_all_of_it_leaves_there() {
        let body = "*** Add File: new.md\n+one\n+\n*** Update File: a.md\n*** Move to: b.md\n@@\n-a\n+b\n*** Update File: b.md\n@@\n-b\n+c\n*** Delete File: gone.md";
        let expected = [
            ("a.md", TextOf::NoFile, Over::WentTo("b.md".to_owned())),
            ("b.md", text("c\n"), Over::WhateverStood),
            ("gone.md", TextOf::NoFile, Over::WhateverStood),
            ("new.md", text("one\n\n"), Over::WhateverStood),
        ];
        let expected = expected.map(|(file, leaves, over)| FileLeft {
            file: file.to_owned(),
            leaves,
            over,
        });
        assert_eq!(left(body, &text("a\n")).unwrap(), expected);
    }

    #[test]
    fn a_file_that_is_moved_to_itself_is_not_worked_out() {
        let body = "*** Update File: a.md\n*** Move to: a.md\n@@\n-a\n+b";
        assert_eq!(
            left(body, &text("a\n")).unwrap()[0].leaves,
            TextOf::NotKnown
        );
    }

    #[test]
    fn a_patch_in_a_form_that_is_not_known_names_no_file_for_certain() {
        for patch in [
            "",
            "*** Begin Patch\n*** End Patch",
            "*** Begin Patch\n*** Delete File: a",
            " *** Begin Patch\n*** Delete File: a\n*** End Patch",
            "*** Begin Patch\n*** Environment ID: far\n*** Delete File: a\n*** End Patch",
            "*** Begin Patch\n*** Add File: a\n+a\n *** Delete File: b\n*** End Patch",
            "*** Begin Patch\n*** Update File: a\n@@\n *** Delete File: b\n*** End Patch",
            "*** Begin Patch\n*** Update File: a\n@@\n*** End Patch",
            "*** Begin Patch\n*** Delete File: a\n*** End Patch\nmore",
            "cat <<'EOF'\n*** Begin Patch\n*** Delete File: a\n*** End Patch\nEOF",
        ] {
            assert_eq!(leaves(patch, &|_| text("a\n")), None, "{patch:?}");
        }
    }
}
