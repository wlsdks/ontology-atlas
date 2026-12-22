//! What changed between two texts of one document, passage by passage.

use std::collections::HashMap;

use answer_format::number::of_count;
use serde::Serialize;
use unicode_segmentation::UnicodeSegmentation;
use vault_document::Document;

use super::blocks::{Block, Part, body_blocks, properties};
use super::sequence::kept_pairs;
use super::words::{
    Segment, SegmentKind, Vocabulary, WordChange, WordCounts, is_word, pieces, word_change,
};

/// Past this many old-by-new comparisons a rewritten stretch is shown as removed, then added.
const MAX_COMPARISONS: usize = 40_000;
/// The shared words, twice counted, of two paragraphs that are one paragraph edited.
const SAME_PASSAGE: f64 = 0.4;
/// A paragraph that only grew: this much of the shorter one stays in the longer one.
const MOST_OF_THE_SHORTER: f64 = 0.7;
const FEWEST_WORDS_TO_HOLD: usize = 4;

/// One changed place: a property, a heading, a paragraph, a list item, a table row or a code block.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Passage {
    pub(super) part: Part,
    /// The property's name, or the nearest heading above; `None` before the first heading, and for
    /// front matter that no property owns, such as a comment.
    pub(super) under: Option<String>,
    /// Prose where the document's definition belongs: before the first `##`, or under the first
    /// heading that names one.
    pub(super) definition: bool,
    pub(super) segments: Vec<Segment>,
    /// Longer than one passage may be: the segments stop before its end.
    pub(super) cut: bool,
}

impl Passage {
    pub(super) fn text_bytes(&self) -> usize {
        self.segments.iter().map(|segment| segment.text.len()).sum()
    }

    /// Drops what stands past `limit` bytes, between two graphemes, and says so.
    pub(super) fn cut_to(&mut self, limit: usize) {
        let mut left = limit;
        for at in 0..self.segments.len() {
            let Some(segment) = self.segments.get_mut(at) else {
                return;
            };
            if segment.text.len() <= left {
                left -= segment.text.len();
                continue;
            }
            let end = segment
                .text
                .grapheme_indices(true)
                .map(|(start, _)| start)
                .take_while(|start| *start <= left)
                .last()
                .unwrap_or_default();
            segment.text.truncate(end);
            self.segments.truncate(at + usize::from(end > 0));
            self.cut = true;
            return;
        }
    }
}

#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct DocumentChange {
    /// Every changed place, properties first, then the body in reading order.
    pub(super) passages: Vec<Passage>,
    pub(crate) words: WordCounts,
    /// Something changed that no passage shows: line breaks, spaces or the order of properties.
    pub(super) unseen: bool,
}

/// `None` for a side where the document is not there.
pub(crate) fn document_change(old: Option<&str>, new: Option<&str>) -> DocumentChange {
    let old_document = Document::from_text(old.unwrap_or_default());
    let new_document = Document::from_text(new.unwrap_or_default());
    let mut change = DocumentChange::default();
    change.compare_properties(&properties(&old_document), &properties(&new_document));
    let (old_body, new_body) = (old_document.body(), new_document.body());
    change.compare_bodies(&body_blocks(&old_body), &body_blocks(&new_body));
    change.unseen |= change.passages.is_empty() && old != new;
    change
}

impl DocumentChange {
    fn push(&mut self, block: &Block<'_>, change: WordChange) {
        self.words.add(change.words);
        self.passages.push(Passage {
            part: block.part,
            under: block.under.clone(),
            definition: block.is_definition,
            segments: change.segments,
            cut: false,
        });
    }

    fn push_whole(&mut self, block: &Block<'_>, kind: SegmentKind) {
        self.push(block, WordChange::whole(kind, &block.text));
    }

    fn push_pair(&mut self, old: &Block<'_>, new: &Block<'_>) {
        if old.text == new.text {
            self.unseen |= old.written != new.written;
        } else {
            self.push(new, word_change(&old.text, &new.text));
        }
    }

    /// By name, so a property that only moved is no change of its value.
    fn compare_properties(&mut self, old: &[Block<'_>], new: &[Block<'_>]) {
        let mut waiting: HashMap<&Option<String>, Vec<&Block<'_>>> = HashMap::new();
        for property in old.iter().rev() {
            waiting.entry(&property.under).or_default().push(property);
        }
        for property in new {
            match waiting.get_mut(&property.under).and_then(Vec::pop) {
                Some(before) => self.push_pair(before, property),
                None => self.push_whole(property, SegmentKind::Added),
            }
        }
        for property in old {
            let is_gone = waiting
                .get(&property.under)
                .is_some_and(|left| left.iter().any(|gone| std::ptr::eq(*gone, property)));
            if is_gone {
                self.push_whole(property, SegmentKind::Removed);
            }
        }
    }

    fn compare_bodies(&mut self, old: &[Block<'_>], new: &[Block<'_>]) {
        let mut numbers: HashMap<(Part, &str), u32> = HashMap::new();
        let old_numbers = block_numbers(old, &mut numbers);
        let new_numbers = block_numbers(new, &mut numbers);
        let (mut old_at, mut new_at) = (0, 0);
        for (old_kept, new_kept) in kept_pairs(&old_numbers, &new_numbers) {
            self.compare_rewritten(
                old.get(old_at..old_kept).unwrap_or_default(),
                new.get(new_at..new_kept).unwrap_or_default(),
            );
            if let (Some(before), Some(after)) = (old.get(old_kept), new.get(new_kept)) {
                self.push_pair(before, after);
            }
            (old_at, new_at) = (old_kept + 1, new_kept + 1);
        }
        self.compare_rewritten(
            old.get(old_at..).unwrap_or_default(),
            new.get(new_at..).unwrap_or_default(),
        );
    }

    fn compare_rewritten(&mut self, old: &[Block<'_>], new: &[Block<'_>]) {
        for (before, after) in same_passages(old, new) {
            match (
                before.and_then(|at| old.get(at)),
                after.and_then(|at| new.get(at)),
            ) {
                (Some(before), Some(after)) => self.push_pair(before, after),
                (Some(before), None) => self.push_whole(before, SegmentKind::Removed),
                (None, Some(after)) => self.push_whole(after, SegmentKind::Added),
                (None, None) => {}
            }
        }
    }
}

/// One number per distinct part and text.
fn block_numbers<'a>(
    blocks: &'a [Block<'_>],
    numbers: &mut HashMap<(Part, &'a str), u32>,
) -> Vec<u32> {
    blocks
        .iter()
        .map(|block| {
            let next = u32::try_from(numbers.len()).unwrap_or(u32::MAX);
            *numbers
                .entry((block.part, block.text.as_str()))
                .or_insert(next)
        })
        .collect()
}

type Placed = (Option<usize>, Option<usize>);

/// Which old block became which new one, in reading order, a removed one before an added one. The
/// pairs hold the most shared words an order-keeping pairing can: O(old · new) comparisons, at
/// most [`MAX_COMPARISONS`].
fn same_passages(old: &[Block<'_>], new: &[Block<'_>]) -> Vec<Placed> {
    if let ([before], [after]) = (old, new)
        && before.part == after.part
    {
        return vec![(Some(0), Some(0))];
    }
    let removed = (0..old.len()).map(|at| (Some(at), None));
    let added = (0..new.len()).map(|at| (None, Some(at)));
    if old.is_empty() || new.is_empty() || old.len() * new.len() > MAX_COMPARISONS {
        return removed.chain(added).collect();
    }

    let mut vocabulary = Vocabulary::default();
    let old_bags = word_bags(old.iter().map(|block| block.text.as_str()), &mut vocabulary);
    let new_bags = word_bags(new.iter().map(|block| block.text.as_str()), &mut vocabulary);
    let columns = new.len() + 1;
    let alike = |old_at: usize, new_at: usize| -> Option<f64> {
        let same_part = old.get(old_at)?.part == new.get(new_at)?.part;
        let alike = old_bags.get(old_at)?.likeness(new_bags.get(new_at)?);
        (same_part && alike >= SAME_PASSAGE).then_some(alike)
    };
    let mut best = vec![0.0_f64; (old.len() + 1) * columns];
    let mut pairs = vec![None; old.len() * columns];
    let cell = |best: &[f64], old_at: usize, new_at: usize| {
        best.get(old_at * columns + new_at)
            .copied()
            .unwrap_or_default()
    };
    for old_at in (0..old.len()).rev() {
        for new_at in (0..new.len()).rev() {
            let likeness = alike(old_at, new_at);
            let paired = likeness.map_or(0.0, |alike| alike + cell(&best, old_at + 1, new_at + 1));
            let apart = cell(&best, old_at + 1, new_at).max(cell(&best, old_at, new_at + 1));
            if let Some(slot) = best.get_mut(old_at * columns + new_at) {
                *slot = paired.max(apart);
            }
            if let Some(slot) = pairs.get_mut(old_at * columns + new_at) {
                *slot = likeness.filter(|_| paired >= apart);
            }
        }
    }

    let mut placed = Vec::with_capacity(old.len() + new.len());
    let (mut old_at, mut new_at) = (0, 0);
    while old_at < old.len() && new_at < new.len() {
        let is_pair = pairs
            .get(old_at * columns + new_at)
            .is_some_and(Option::is_some);
        if is_pair {
            placed.push((Some(old_at), Some(new_at)));
            old_at += 1;
            new_at += 1;
        } else if cell(&best, old_at + 1, new_at) >= cell(&best, old_at, new_at + 1) {
            placed.push((Some(old_at), None));
            old_at += 1;
        } else {
            placed.push((None, Some(new_at)));
            new_at += 1;
        }
    }
    placed.extend((old_at..old.len()).map(|at| (Some(at), None)));
    placed.extend((new_at..new.len()).map(|at| (None, Some(at))));
    placed
}

/// A text's words by number, sorted, each as often as it is written.
pub(super) struct WordBag(Vec<u32>);

pub(super) fn word_bags<'a>(
    texts: impl Iterator<Item = &'a str>,
    vocabulary: &mut Vocabulary<'a>,
) -> Vec<WordBag> {
    texts.map(|text| WordBag::of(text, vocabulary)).collect()
}

impl WordBag {
    fn of<'a>(text: &'a str, vocabulary: &mut Vocabulary<'a>) -> Self {
        let mut words: Vec<u32> = pieces(text)
            .into_iter()
            .filter(|piece| is_word(piece))
            .map(|word| vocabulary.number(word))
            .collect();
        words.sort_unstable();
        Self(words)
    }

    /// 1 for the same words, 0 for none shared. O(words) in both.
    pub(super) fn likeness(&self, other: &Self) -> f64 {
        let (mut mine, mut theirs) = (self.0.iter().peekable(), other.0.iter().peekable());
        let mut shared = 0_usize;
        while let (Some(a), Some(b)) = (mine.peek(), theirs.peek()) {
            match a.cmp(b) {
                std::cmp::Ordering::Less => drop(mine.next()),
                std::cmp::Ordering::Greater => drop(theirs.next()),
                std::cmp::Ordering::Equal => {
                    shared += 1;
                    mine.next();
                    theirs.next();
                }
            }
        }
        let all = self.0.len() + other.0.len();
        if all == 0 {
            return 0.0;
        }
        let both = 2.0 * of_count(shared) / of_count(all);
        let shorter = self.0.len().min(other.0.len());
        let holds = shared >= FEWEST_WORDS_TO_HOLD
            && of_count(shared) >= MOST_OF_THE_SHORTER * of_count(shorter);
        if holds { both.max(SAME_PASSAGE) } else { both }
    }
}
