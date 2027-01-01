//! A part that a person selected in a text, which alone no longer says what it is: the value of
//! `password: swordfish` is an ordinary word without its name.

use std::collections::{HashMap, HashSet};

use confined_files::composed_name;
use secret_text::MASK;

use super::masked_markdown;
use super::text::visible;

/// `part` of `whole`, a text of Markdown, with what [`masked_markdown`] masks there masked too. `None` where
/// nothing of the part is, and it goes as it was selected. The part comes off a screen, without most marks of
/// Markdown, and may be of the text as it was written.
///
/// All of it, or else each line, stays where the masked text has it in as many places as the whole does, so none of
/// them was masked. What has no such place is read word by word, for a few thousand letters.
pub fn masked_part(part: &str, whole: &str) -> Option<String> {
    let shown = Places::of(&masked_markdown(whole)?);
    let written = Places::of(&visible(&composed_name(whole)));
    let part = visible(&composed_name(part));
    let mut kept = String::with_capacity(part.len());
    if stays(&part, &written, &shown) {
        kept.push_str(&part);
    } else {
        let mut known = HashMap::new();
        for line in part.split_inclusive('\n') {
            if stays(line, &written, &shown) {
                kept.push_str(line);
                continue;
            }
            for piece in line.split_inclusive(char::is_whitespace) {
                let word = piece.trim_end();
                let is_kept = *known
                    .entry(word)
                    .or_insert_with(|| shown.has_word(word) && stays(word, &written, &shown));
                kept.push_str(if is_kept || word.is_empty() {
                    word
                } else {
                    MASK
                });
                kept.push_str(piece.get(word.len()..).unwrap_or_default());
            }
        }
    }
    kept.contains(MASK).then_some(kept)
}

/// Whether the masked text shows `piece` wherever the whole has it. One that has a place more there is, or is a
/// part of, what was masked.
fn stays(piece: &str, written: &Places, shown: &Places) -> bool {
    let is_as_often = |piece: &str, of: fn(&Places) -> &str| {
        let times = (times(of(written), piece), times(of(shown), piece));
        matches!(times, (Some(written), Some(shown)) if shown > 0 && written <= shown)
    };
    // Marks alone may be a secret, which the words beside them do not tell.
    let mut words = piece.split_whitespace();
    let marks_stay =
        words.all(|word| !plain(word).is_empty() || is_as_often(word, |places| &places.text));
    let plain = plain(piece);
    marks_stay && (plain.is_empty() || is_as_often(&plain, |places| &places.plain))
}

/// A text as a screen shows it, whatever its marks and the width of its lines.
struct Places {
    /// As it is written.
    text: String,
    plain: String,
    words: HashSet<String>,
}

impl Places {
    fn of(text: &str) -> Self {
        let plain = plain(text);
        let words = plain.split(' ').map(str::to_owned).collect();
        Self {
            text: text.to_owned(),
            plain,
            words,
        }
    }

    /// As a word of its own.
    fn has_word(&self, word: &str) -> bool {
        let plain = plain(word);
        plain.is_empty() || self.words.contains(&plain)
    }
}

/// How often `piece` stands in `text`, also over itself. `None` where counting takes too long.
fn times(text: &str, piece: &str) -> Option<usize> {
    const MOST_LETTERS: usize = 20_000_000;
    let step = piece.chars().next().map_or(1, char::len_utf8);
    let (mut from, mut times) = (0, 0);
    while let Some(at) = text.get(from..).and_then(|rest| rest.find(piece)) {
        times += 1;
        if times * piece.len() > MOST_LETTERS {
            return None;
        }
        from += at + step;
    }
    Some(times)
}

/// Without the marks of Markdown that stand in and around a word, and with one space for each blank.
fn plain(text: &str) -> String {
    let text = text.replace(['*', '_', '`', '~', '\\'], "");
    let words: Vec<&str> = text.split_whitespace().collect();
    words.join(" ")
}
