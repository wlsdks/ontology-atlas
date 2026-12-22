//! A patch as the lines of the screen, in the order they are drawn.

use serde::Serialize;

use super::patch::{Patch, Sign};
use crate::git::passages::words::{Segment, SegmentKind, word_change};

/// Past this many characters a line stands directly over its own new one: two long lines a block
/// apart cannot be compared by eye.
const LONG_LINE: usize = 120;
/// The longest line whose changed words are marked; a longer one is shown whole. No sentence comes
/// near it, and a minified file has lines of megabytes.
const LONGEST_MARKED: usize = 16 * 1024;
/// Text compared for changed words in one file, which holds the work of a long one to a moment.
const MARKED_IN_A_FILE: usize = 512 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(super) struct GitLine {
    kind: LineKind,
    /// Its number in the file before, and after.
    old: Option<usize>,
    new: Option<usize>,
    /// Joined they are the line.
    pieces: Vec<Piece>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum LineKind {
    Same,
    Removed,
    Added,
    /// Unchanged lines left out between two places.
    Gap,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(in crate::git) struct Piece {
    pub(in crate::git) text: String,
    /// It is a changed word of a line that is otherwise kept.
    pub(in crate::git) marked: bool,
}

/// The lines of `patch`, ending with the changed line that is the `limit`th, and how many changed
/// lines they hold.
pub(super) fn drawn(patch: &Patch, limit: usize) -> (Vec<GitLine>, usize) {
    let mut drawing = Drawing {
        lines: Vec::new(),
        shown: 0,
        limit,
        to_mark: MARKED_IN_A_FILE,
    };
    for (at, place) in patch.places.iter().enumerate() {
        if drawing.is_full() {
            break;
        }
        if at > 0 {
            drawing.lines.push(GitLine {
                kind: LineKind::Gap,
                old: None,
                new: None,
                pieces: Vec::new(),
            });
        }
        let (mut old, mut new) = (place.old, place.new);
        let mut block = Block::default();
        for (sign, text) in &place.lines {
            match sign {
                Sign::Same => {
                    drawing.block(std::mem::take(&mut block));
                    if drawing.is_full() {
                        break;
                    }
                    drawing.lines.push(GitLine {
                        kind: LineKind::Same,
                        old: Some(old),
                        new: Some(new),
                        pieces: whole(text),
                    });
                    (old, new) = (old + 1, new + 1);
                }
                Sign::Removed => {
                    block.removed.push((old, text));
                    old += 1;
                }
                Sign::Added => {
                    block.added.push((new, text));
                    new += 1;
                }
            }
        }
        drawing.block(block);
    }
    (drawing.lines, drawing.shown)
}

/// The removed lines and the added ones that took their place.
#[derive(Default)]
struct Block<'a> {
    removed: Vec<(usize, &'a str)>,
    added: Vec<(usize, &'a str)>,
}

struct Drawing {
    lines: Vec<GitLine>,
    shown: usize,
    limit: usize,
    to_mark: usize,
}

impl Drawing {
    fn is_full(&self) -> bool {
        self.shown >= self.limit
    }

    fn block(&mut self, block: Block<'_>) {
        let is_one_for_one = block.removed.len() == block.added.len();
        if !is_one_for_one {
            for (number, text) in block.removed {
                self.changed(LineKind::Removed, number, whole(text));
            }
            for (number, text) in block.added {
                self.changed(LineKind::Added, number, whole(text));
            }
            return;
        }
        let room = self.limit.saturating_sub(self.shown);
        let mut removed = Vec::new();
        let mut added = Vec::new();
        let mut is_long = false;
        // Every line decides the order; only those with room are compared.
        for (at, (before, after)) in block.removed.iter().zip(&block.added).enumerate() {
            is_long |= [before.1, after.1]
                .iter()
                .any(|text| text.chars().nth(LONG_LINE).is_some());
            let (old, new) = if at < room {
                self.marks(before.1, after.1)
            } else {
                (Vec::new(), Vec::new())
            };
            removed.push((before.0, old));
            added.push((after.0, new));
        }
        if is_long {
            for ((old, before), (new, after)) in removed.into_iter().zip(added) {
                self.changed(LineKind::Removed, old, before);
                self.changed(LineKind::Added, new, after);
            }
            return;
        }
        for (number, pieces) in removed {
            self.changed(LineKind::Removed, number, pieces);
        }
        for (number, pieces) in added {
            self.changed(LineKind::Added, number, pieces);
        }
    }

    fn changed(&mut self, kind: LineKind, number: usize, pieces: Vec<Piece>) {
        if self.is_full() {
            return;
        }
        self.shown += 1;
        let is_old = kind == LineKind::Removed;
        self.lines.push(GitLine {
            kind,
            old: is_old.then_some(number),
            new: (!is_old).then_some(number),
            pieces,
        });
    }

    /// The two lines with their changed words apart. Two that keep no word are each marked by
    /// their band alone.
    fn marks(&mut self, before: &str, after: &str) -> (Vec<Piece>, Vec<Piece>) {
        let length = before.len() + after.len();
        if before.len().max(after.len()) > LONGEST_MARKED || length > self.to_mark {
            return (whole(before), whole(after));
        }
        self.to_mark -= length;
        words_apart(before, after).unwrap_or_else(|| (whole(before), whole(after)))
    }
}

/// Two lines as their words, those the other has not marked; `None` when they keep no word.
pub(in crate::git) fn words_apart(before: &str, after: &str) -> Option<(Vec<Piece>, Vec<Piece>)> {
    let change = word_change(before, after);
    let is_kept = |segment: &Segment| segment.kind == SegmentKind::Kept;
    if !change.segments.iter().any(is_kept) {
        return None;
    }
    let side = |other: SegmentKind| {
        let of_side = change.segments.iter().filter(|it| it.kind != other);
        let pieces = of_side.map(|segment| Piece {
            text: segment.text.clone(),
            marked: !is_kept(segment),
        });
        joined(pieces)
    };
    Some((side(SegmentKind::Added), side(SegmentKind::Removed)))
}

/// The most characters that part two marks and are still drawn as one with them.
const JOINS_MARKS: usize = 2;

/// `pieces` with alike neighbours as one, and two marks as one where only a space or a sign or two
/// parts them: a mark broken at every bracket reads as many changes.
fn joined(pieces: impl Iterator<Item = Piece>) -> Vec<Piece> {
    let is_slight =
        |gap: &str| gap.chars().count() <= JOINS_MARKS && !gap.chars().any(char::is_alphanumeric);
    let mut held: Vec<Piece> = Vec::new();
    for piece in pieces {
        if piece.marked
            && held.len() > 1
            && held
                .last()
                .is_some_and(|gap| !gap.marked && is_slight(&gap.text))
        {
            let gap = held.pop().map_or_default(|gap| gap.text);
            if let Some(mark) = held.last_mut() {
                mark.text.push_str(&gap);
            }
        }
        match held.last_mut() {
            Some(last) if last.marked == piece.marked => last.text.push_str(&piece.text),
            _ => held.push(piece),
        }
    }
    held
}

pub(in crate::git) fn whole(text: &str) -> Vec<Piece> {
    vec![Piece {
        text: text.to_string(),
        marked: false,
    }]
}
