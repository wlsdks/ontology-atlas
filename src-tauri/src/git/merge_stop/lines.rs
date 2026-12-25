//! The text of a file in conflict, each side apart.

use std::collections::HashSet;
use std::path::Path;

use serde::Serialize;

use super::conflicts::{GitConflict, Shape};
use super::marks;
use super::stopped::Conflict;
use crate::git::document::withheld::{FileOnDisk, read_without_links};
use crate::git::passages::words::word_count;
use crate::git::repository_changes::{Piece, whole, words_apart};
use crate::git::repository_files::printed;

/// Lines sent at most, as of any other file.
const MOST_SHOWN: usize = 3_000;
/// Lines of the file sent on each side of a place.
const AROUND: usize = 3;
/// The largest text that is read, and with it what a side deleted on the other may hold.
const LONGEST_TEXT: u64 = 2 * 1024 * 1024;
/// A line is like another when it shares this many hundredths of its words.
const ALIKE: usize = 60;
/// Lines of one side that a line of the other is compared with, the nearest first.
const COMPARED_WITH: usize = 40;
/// Text compared word by word in one file, which holds the work of a long one to a moment. Every line
/// after it is shown whole.
const COMPARED_IN_A_FILE: usize = 512 * 1024;

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct GitConflictLines {
    path: String,
    /// Of the file as it was read.
    stamp: String,
    #[serde(flatten)]
    content: Content,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "form", rename_all = "camelCase")]
enum Content {
    /// Each conflict with its two sides. What both started from stands under neither.
    Sides {
        places: Vec<Place>,
        shown: usize,
        total: usize,
    },
    /// The marks do not pair up, or the file has none any more.
    AsItStands {
        lines: Vec<String>,
        shown: usize,
        total: usize,
    },
    /// The other side deleted it.
    OneSide {
        lines: Vec<String>,
        shown: usize,
        total: usize,
    },
    None {
        why: Why,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Why {
    Secret,
    Binary,
    TooLarge,
    Unreadable,
}

/// Every line is counted from 1, in the file on disk.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Place {
    /// Of the start mark.
    line: usize,
    /// The lines right above it.
    before: Vec<String>,
    ours: Vec<SideLine>,
    /// Of the first line after the mark between the sides.
    theirs_line: usize,
    theirs: Vec<SideLine>,
    /// Of the first line after the end mark.
    after_line: usize,
    /// The lines right below it; one that stands above the next place is there alone.
    after: Vec<String>,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
struct SideLine {
    /// Joined they are the line. A marked one is a word this side alone has.
    pieces: Vec<Piece>,
    /// The other side has a line with most of its words.
    alike: bool,
}

pub(super) fn read(repo_root: &Path, conflict: &Conflict, shown: &GitConflict) -> GitConflictLines {
    GitConflictLines {
        path: shown.path.clone(),
        stamp: shown.stamp.clone(),
        content: content(repo_root, conflict, shown).unwrap_or_else(|why| Content::None { why }),
    }
}

fn content(repo_root: &Path, conflict: &Conflict, of: &GitConflict) -> Result<Content, Why> {
    if of.is_withheld {
        return Err(Why::Secret);
    }
    if matches!(of.shape, Shape::DeletedHere | Shape::DeletedThere) {
        return one_side(repo_root, conflict);
    }
    let file = repo_root.join(&of.path);
    let text = match read_without_links(repo_root, &file, LONGEST_TEXT) {
        FileOnDisk::Read(text) => as_text(text)?,
        FileOnDisk::TooLarge => return Err(Why::TooLarge),
        _ => return Err(Why::Unreadable),
    };
    let sides = (of.shape == Shape::Marks).then(|| of.marks.sides(&text));
    let Some(sides) = sides.flatten() else {
        let (lines, shown, total) = cut(&text);
        return Ok(Content::AsItStands {
            lines,
            shown,
            total,
        });
    };
    let lines: Vec<&str> = text.lines().collect();
    let around = around(&lines, &sides);
    let total = sides
        .iter()
        .zip(&around)
        .map(|(place, (before, after))| {
            before.len() + place.ours.len() + place.theirs.len() + after.len()
        })
        .sum();
    let mut room = MOST_SHOWN;
    let mut to_compare = COMPARED_IN_A_FILE;
    let mut places = Vec::new();
    for (place, (before, after)) in sides.iter().zip(around) {
        if room == 0 {
            break;
        }
        let before = plain(before, &mut room);
        let mut side = |own: &[&str], other: &[&str]| {
            let own = own.get(..room).unwrap_or(own);
            room -= own.len();
            compared(own, other, &mut to_compare)
        };
        places.push(Place {
            line: place.line,
            before,
            ours: side(&place.ours, &place.theirs),
            theirs_line: place.theirs_line,
            theirs: side(&place.theirs, &place.ours),
            after_line: place.end + 1,
            after: plain(after, &mut room),
        });
    }
    Ok(Content::Sides {
        places,
        shown: MOST_SHOWN - room,
        total,
    })
}

/// The lines above and below each place. What stands between two is nowhere twice.
fn around<'t, 'l>(
    lines: &'l [&'t str],
    places: &[marks::Place<'_>],
) -> Vec<(&'l [&'t str], &'l [&'t str])> {
    let mut starts = places.iter().map(|place| place.line - 1);
    let mut from = starts
        .next()
        .map_or(0, |start| start.saturating_sub(AROUND));
    let each = places.iter().map(|place| {
        let above = from..place.line - 1;
        let next = starts.next();
        let gap = next.unwrap_or(lines.len()).saturating_sub(place.end);
        // The next place takes its lines first.
        let of_next = next.map_or(0, |_| gap.min(AROUND));
        from = place.end + gap - of_next;
        let below = place.end..place.end + (gap - of_next).min(AROUND);
        let at = |range| lines.get(range).unwrap_or_default();
        (at(above), at(below))
    });
    each.collect()
}

fn plain(lines: &[&str], room: &mut usize) -> Vec<String> {
    let lines = lines.get(..*room).unwrap_or(lines);
    *room -= lines.len();
    lines.iter().map(|line| shown_line(line)).collect()
}

fn one_side(repo_root: &Path, conflict: &Conflict) -> Result<Content, Why> {
    let sides = &conflict.sides;
    let entry = sides.ours.as_ref().or(sides.theirs.as_ref());
    let entry = entry.ok_or(Why::Unreadable)?;
    if !entry.is_file() {
        return Err(Why::Binary);
    }
    let of_blob = |args: &[&str]| printed(repo_root, args, b"").map_err(|_| Why::Unreadable);
    let size = of_blob(&["cat-file", "-s", &entry.id])?;
    let size = String::from_utf8_lossy(&size).trim().parse::<u64>();
    if size.map_err(|_| Why::Unreadable)? > LONGEST_TEXT {
        return Err(Why::TooLarge);
    }
    let text = as_text(of_blob(&["cat-file", "blob", &entry.id])?)?;
    let (lines, shown, total) = cut(&text);
    Ok(Content::OneSide {
        lines,
        shown,
        total,
    })
}

fn as_text(bytes: Vec<u8>) -> Result<String, Why> {
    if bytes.contains(&0) {
        return Err(Why::Binary);
    }
    Ok(String::from_utf8(bytes)
        .unwrap_or_else(|error| String::from_utf8_lossy(error.as_bytes()).into_owned()))
}

fn shown_line(line: &str) -> String {
    secret_text::without_secrets(line).unwrap_or_else(|| line.to_string())
}

fn cut(text: &str) -> (Vec<String>, usize, usize) {
    let total = text.lines().count();
    let lines = text.lines().take(MOST_SHOWN).map(shown_line);
    let lines: Vec<String> = lines.collect();
    let shown = lines.len();
    (lines, shown, total)
}

/// The lines of one side beside those of the other, while there is text left `to_compare`.
fn compared(own: &[&str], other: &[&str], to_compare: &mut usize) -> Vec<SideLine> {
    let equal: HashSet<&str> = other.iter().copied().collect();
    let other: Vec<String> = other.iter().map(|line| shown_line(line)).collect();
    let other: Vec<&str> = other.iter().map(String::as_str).collect();
    let alike_as_shown: HashSet<&str> = other.iter().copied().collect();
    let each = own.iter().enumerate();
    each.map(|(at, line)| {
        let shown = shown_line(line);
        let best = if equal.contains(line) {
            Some(whole(&shown))
        } else if alike_as_shown.contains(shown.as_str()) {
            Some(hidden_marked(&shown))
        } else {
            nearest_alike(at, &shown, &other, to_compare)
        };
        SideLine {
            alike: best.is_some(),
            pieces: best.unwrap_or_else(|| whole(&shown)),
        }
    })
    .collect()
}

/// A line that differs from the other side's in what is hidden alone, which no words would show.
fn hidden_marked(shown: &str) -> Vec<Piece> {
    let mut pieces = Vec::new();
    for (at, text) in shown.split(secret_text::MASK).enumerate() {
        if at > 0 {
            pieces.push(Piece {
                text: secret_text::MASK.to_string(),
                marked: true,
            });
        }
        if !text.is_empty() {
            pieces.push(Piece {
                text: text.to_string(),
                marked: false,
            });
        }
    }
    pieces
}

/// The words of `line` beside the line of `other` it shares most with, of two as like the nearer.
fn nearest_alike(
    at: usize,
    line: &str,
    other: &[&str],
    to_compare: &mut usize,
) -> Option<Vec<Piece>> {
    let mut near: Vec<(usize, &str)> = other.iter().copied().enumerate().collect();
    near.sort_by_key(|(of_other, _)| of_other.abs_diff(at));
    let mut best: Option<(usize, Vec<Piece>)> = None;
    for (_, other) in near.into_iter().take(COMPARED_WITH) {
        let Some(left) = to_compare.checked_sub(line.len() + other.len()) else {
            break;
        };
        *to_compare = left;
        let Some((pieces, _)) = words_apart(line, other) else {
            continue;
        };
        let share = share_of_words(&pieces);
        if share >= ALIKE && best.as_ref().is_none_or(|(most, _)| share > *most) {
            best = Some((share, pieces));
        }
    }
    best.map(|(_, pieces)| pieces)
}

/// How many hundredths of the words are the other line's too.
fn share_of_words(pieces: &[Piece]) -> usize {
    let count = |is_marked: bool| -> usize {
        let of_kind = pieces.iter().filter(|piece| piece.marked == is_marked);
        of_kind.map(|piece| word_count(&piece.text)).sum()
    };
    let kept = count(false);
    (kept * 100).checked_div(kept + count(true)).unwrap_or(0)
}
