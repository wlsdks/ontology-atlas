//! A part that a person selected in a text, which alone no longer says what it is: the value of
//! `password: swordfish` is an ordinary word without its name.

use confined_files::composed_name;
use secret_text::MASK;

use super::masked_markdown;
use super::text::visible;

/// `part` of `whole`, a text of Markdown, with what [`masked_markdown`] masks there masked too. The part comes
/// off a screen, without the marks of Markdown, and may be of the text as it was written. A word that the
/// masked text does not show goes.
pub fn masked_part(part: &str, whole: &str) -> String {
    let part = visible(&composed_name(part));
    let shown = masked_markdown(whole).unwrap_or_else(|| visible(&composed_name(whole)));
    if words_alone(&shown).contains(&words_alone(&part)) {
        return part;
    }
    let mut kept = String::with_capacity(part.len());
    for piece in part.split_inclusive(char::is_whitespace) {
        let word = piece.trim_end();
        let mut runs = word.split(|letter: char| !letter.is_alphanumeric());
        if runs.all(|run| shown.contains(run)) {
            kept.push_str(word);
        } else {
            kept.push_str(MASK);
        }
        kept.push_str(&piece[word.len()..]);
    }
    masked_markdown(&kept).unwrap_or(kept)
}

/// The letters, digits and masks, which a screen shows as they are written.
fn words_alone(text: &str) -> String {
    let is_kept = |letter: &char| letter.is_alphanumeric() || MASK.contains(*letter);
    text.chars().filter(is_kept).collect()
}
