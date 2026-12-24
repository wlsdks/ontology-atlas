//! Changed words inside a kept sentence.
//!
//! A word is a Unicode word (UAX #29) whose ends are also ends of a grapheme, so Hangul, Thai and
//! joined emoji are never cut; the marks and spaces between words are pieces of their own.

use std::collections::HashMap;
use std::ops::Range;

use serde::Serialize;
use unicode_segmentation::UnicodeSegmentation;

use super::sequence::kept_pairs;

/// Up to this many kept words between two edits belong to the replaced phrase around them.
const WORDS_INSIDE_A_PHRASE: usize = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(in crate::git) enum SegmentKind {
    Kept,
    Removed,
    Added,
}

/// Kept and removed segments joined are the text before; kept and added ones the text after.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(in crate::git) struct Segment {
    pub(in crate::git) kind: SegmentKind,
    pub(in crate::git) text: String,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WordCounts {
    pub(crate) added: usize,
    pub(crate) removed: usize,
}

impl WordCounts {
    pub(super) fn add(&mut self, other: Self) {
        self.added += other.added;
        self.removed += other.removed;
    }
}

/// One number per distinct word, so texts compare by number.
#[derive(Default)]
pub(super) struct Vocabulary<'a>(HashMap<&'a str, u32>);

impl<'a> Vocabulary<'a> {
    pub(super) fn number(&mut self, piece: &'a str) -> u32 {
        // A text has far fewer words than that: `MAX_DOCUMENT_BYTES`.
        let next = u32::try_from(self.0.len()).unwrap_or(u32::MAX);
        *self.0.entry(piece).or_insert(next)
    }
}

pub(super) fn is_word(piece: &str) -> bool {
    piece.chars().any(char::is_alphanumeric)
}

/// The words and what stands between them; joined they are `text`.
pub(super) fn pieces(text: &str) -> Vec<&str> {
    if text.is_ascii() {
        return text.split_word_bounds().collect();
    }
    let mut graphemes = text.grapheme_indices(true).map(|(at, _)| at).peekable();
    let mut found = Vec::new();
    let mut start = 0;
    for (at, _) in text.split_word_bound_indices() {
        while graphemes.next_if(|boundary| *boundary < at).is_some() {}
        if at > start && graphemes.peek() == Some(&at) {
            found.extend(text.get(start..at));
            start = at;
        }
    }
    found.extend(text.get(start..).filter(|rest| !rest.is_empty()));
    found
}

pub(in crate::git) fn word_count(text: &str) -> usize {
    pieces(text)
        .into_iter()
        .filter(|piece| is_word(piece))
        .count()
}

/// A stretch of both texts: the same pieces on each side, or what replaced what.
struct Stretch {
    kept: bool,
    old: Range<usize>,
    new: Range<usize>,
}

pub(in crate::git) struct WordChange {
    pub(in crate::git) segments: Vec<Segment>,
    pub(super) words: WordCounts,
}

/// `old` against `new` word by word.
pub(in crate::git) fn word_change(old: &str, new: &str) -> WordChange {
    let mut vocabulary = Vocabulary::default();
    let old = Pieces::of(old, &mut vocabulary);
    let new = Pieces::of(new, &mut vocabulary);
    let mut stretches = join_phrases(stretches(&old, &new), &old, &new);
    let kept: usize = stretches
        .iter()
        .filter(|stretch| stretch.kept)
        .map(|stretch| old.words(&stretch.old))
        .sum();
    let shorter = old
        .words(&(0..old.numbers.len()))
        .min(new.words(&(0..new.numbers.len())));
    if kept * 3 < shorter {
        stretches = vec![Stretch {
            kept: false,
            old: 0..old.numbers.len(),
            new: 0..new.numbers.len(),
        }];
    }
    let mut change = WordChange {
        segments: Vec::new(),
        words: WordCounts::default(),
    };
    for stretch in &stretches {
        if stretch.kept {
            change.push(SegmentKind::Kept, old.text(&stretch.old));
        } else {
            change.words.removed += old.words(&stretch.old);
            change.words.added += new.words(&stretch.new);
            change.push(SegmentKind::Removed, old.text(&stretch.old));
            change.push(SegmentKind::Added, new.text(&stretch.new));
        }
    }
    change
}

impl WordChange {
    /// `text` that came or went whole.
    pub(super) fn whole(kind: SegmentKind, text: &str) -> Self {
        let count = word_count(text);
        let mut change = Self {
            segments: Vec::new(),
            words: WordCounts {
                added: if kind == SegmentKind::Added { count } else { 0 },
                removed: if kind == SegmentKind::Removed {
                    count
                } else {
                    0
                },
            },
        };
        change.push(kind, text);
        change
    }

    fn push(&mut self, kind: SegmentKind, text: &str) {
        if !text.is_empty() {
            self.segments.push(Segment {
                kind,
                text: text.to_string(),
            });
        }
    }
}

/// A text's pieces by number, with where each starts and how many words stand before it.
struct Pieces<'a> {
    text: &'a str,
    numbers: Vec<u32>,
    starts: Vec<usize>,
    words_before: Vec<usize>,
}

impl<'a> Pieces<'a> {
    fn of(text: &'a str, vocabulary: &mut Vocabulary<'a>) -> Self {
        let mut read = Self {
            text,
            numbers: Vec::new(),
            starts: vec![0],
            words_before: vec![0],
        };
        let (mut end, mut words) = (0, 0);
        for piece in pieces(text) {
            end += piece.len();
            words += usize::from(is_word(piece));
            read.numbers.push(vocabulary.number(piece));
            read.starts.push(end);
            read.words_before.push(words);
        }
        read
    }

    fn text(&self, range: &Range<usize>) -> &'a str {
        let at = |piece: usize| self.starts.get(piece).copied().unwrap_or(self.text.len());
        self.text
            .get(at(range.start)..at(range.end))
            .unwrap_or_default()
    }

    fn words(&self, range: &Range<usize>) -> usize {
        let before = |piece: usize| self.words_before.get(piece).copied().unwrap_or_default();
        before(range.end) - before(range.start)
    }
}

/// Kept and changed stretches in turn.
fn stretches(old: &Pieces<'_>, new: &Pieces<'_>) -> Vec<Stretch> {
    let mut found: Vec<Stretch> = Vec::new();
    let (mut old_at, mut new_at) = (0, 0);
    let changed = |old: Range<usize>, new: Range<usize>| {
        (!old.is_empty() || !new.is_empty()).then_some(Stretch {
            kept: false,
            old,
            new,
        })
    };
    for (old_kept, new_kept) in kept_pairs(&old.numbers, &new.numbers) {
        let gap = changed(old_at..old_kept, new_at..new_kept);
        let continues = gap.is_none();
        found.extend(gap);
        (old_at, new_at) = (old_kept + 1, new_kept + 1);
        match found.last_mut().filter(|last| continues && last.kept) {
            Some(last) => {
                last.old.end = old_at;
                last.new.end = new_at;
            }
            None => found.push(Stretch {
                kept: true,
                old: old_kept..old_at,
                new: new_kept..new_at,
            }),
        }
    }
    found.extend(changed(
        old_at..old.numbers.len(),
        new_at..new.numbers.len(),
    ));
    found
}

/// Two edits a few kept words apart are one replaced phrase, when at least one of them replaces.
fn join_phrases(stretches: Vec<Stretch>, old: &Pieces<'_>, new: &Pieces<'_>) -> Vec<Stretch> {
    let replaces = |stretch: &Stretch| old.words(&stretch.old) > 0 && new.words(&stretch.new) > 0;
    let mut joined: Vec<Stretch> = Vec::new();
    for mut stretch in stretches {
        while !stretch.kept
            && let [.., before, between] = joined.as_slice()
            && old.words(&between.old) <= WORDS_INSIDE_A_PHRASE
            && (replaces(before) || replaces(&stretch))
        {
            stretch.old.start = before.old.start;
            stretch.new.start = before.new.start;
            joined.truncate(joined.len() - 2);
        }
        joined.push(stretch);
    }
    joined
}
