//! A person's or an agent's words with what may be a secret masked, for what is kept of a work and for its
//! branch and folder. In doubt words go: a secret shown stays shown.
//!
//! It knows a secret in three ways, over the whole text and past the end of a line:
//!
//! - by what it is alone: a private key, a login in an address, the shape of a token, a word that reads as
//!   chance (`shapes`);
//! - by a name beside it, as "password", in English, Korean, Japanese or Chinese (`names`). The name opens a
//!   short window (`window`): the word behind a `:`, a `=` or an arrow goes, be it an ordinary one, and of
//!   the other words each with a digit or a symbol, and near the name each that is quoted or has a capital
//!   inside. What reads as a file, a version, a count, a date or an option stays;
//! - by a mask right before it, as the end of a token that a space or a line cut.
//!
//! It is a list and cannot know every secret: an ordinary word after a space or "is" stays, and so does one
//! beside a name that is not in the list.

#![forbid(unsafe_code)]

mod markdown;
mod names;
mod part;
mod shapes;
mod text;
mod window;
/// For the tests of what keeps masked words.
#[cfg(any(test, feature = "test-hooks"))]
pub mod written_secrets;

pub use markdown::masked_markdown;
pub use part::masked_part;
use secret_text::{MASK, mask_secrets};

use shapes::Reads;
use text::{Letters, visible};

/// `text` in one spelling, with [`MASK`] for each secret and for what looks like one.
pub fn masked(text: &str) -> String {
    let text = shapes::without_private_keys(&visible(&confined_files::composed_name(text)));
    let letters = Letters::of(&mask_secrets(&text));
    let mut hidden = letters.masks();
    shapes::hide(&letters, Reads::Words, &mut hidden);
    window::hide(&letters, &mut hidden);
    shapes::hide_what_a_cut_left(&letters, &mut hidden);
    letters.without(&hidden)
}

/// `text` as it is given under `name`, which may say what it is: the field it goes into, or its key. Under a sure
/// name of a secret all of it goes, as a passphrase is several words.
pub fn masked_value(name: &str, text: &str) -> String {
    let alone = masked(text);
    let named = masked(&format!("{name}: {text}"));
    let before = format!("{}: ", masked(name));
    let named = named.strip_prefix(&before).unwrap_or(MASK);
    let letters = Letters::of(&visible(&confined_files::composed_name(name)));
    let is_all_of_it = !text.trim().is_empty()
        && names::ends_with_a_sure_name(&letters).is_some_and(|ends| ends || named != alone);
    if is_all_of_it { MASK } else { named }.to_owned()
}

/// What a mask in `told`, which is `text` masked, stands for.
pub fn taken_out(text: &str, told: &str) -> Vec<String> {
    let text = visible(&confined_files::composed_name(text));
    let mut between = told.split(MASK);
    let Some(mut rest) = text.strip_prefix(between.next().unwrap_or_default()) else {
        return vec![text];
    };
    let mut taken = Vec::new();
    let mut between = between.peekable();
    while let Some(next) = between.next() {
        let to = if between.peek().is_none() {
            rest.strip_suffix(next).map(str::len)
        } else {
            rest.find(next)
        };
        let to = to.unwrap_or(rest.len());
        taken.push(rest.get(..to).unwrap_or_default().trim().to_owned());
        rest = rest.get(to + next.len()..).unwrap_or_default();
    }
    // A mask may stand for a name too, as for `token=abc123`.
    let values = taken.iter().filter_map(|one| one.rsplit_once(['=', ':']));
    let values: Vec<String> = values.map(|(_, value)| value.trim().to_owned()).collect();
    taken.extend(values);
    taken.retain(|one| !one.is_empty() && one != MASK);
    taken
}

/// [`masked`] for one short line, whose reader can spare words: once a mask may have left the end of its
/// secret behind, a space or a line further, nothing after it stays.
pub fn without_secrets(text: &str) -> String {
    let mut kept = masked(text);
    let cut = kept.match_indices(MASK).find_map(|(at, _)| {
        let end = at + MASK.len();
        let mut after = kept.get(end..)?.chars();
        let next = after.find(|next| next.is_alphanumeric())?;
        next.is_ascii().then_some(end)
    });
    if let Some(cut) = cut {
        kept.truncate(cut);
    }
    kept
}

#[cfg(test)]
mod tests;
