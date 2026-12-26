//! The two numbers a change of the mask is judged by. `--nocapture` prints them, with each miss.

use super::forms::{KEYS, KNOWN, LATER, NAMELESS, NEXT};
use super::{kept_of_a_message, masked, whole};

#[test]
fn how_many_secrets_are_shown_and_how_many_sentences_are_changed() {
    let forms = KNOWN.iter().chain(NEXT).chain(LATER).chain(NAMELESS);
    let keys = KEYS.iter().map(|key| (*key, "body-of-it"));
    let forms: Vec<(&str, &str)> = forms.copied().chain(keys).collect();
    let shown = forms.iter().filter(|(text, secret)| {
        let kept = kept_of_a_message(&whole(text));
        let is_shown = kept.contains(secret);
        if is_shown {
            println!("shown: {kept:?}");
        }
        is_shown
    });
    let shown = shown.count();
    println!("{shown} of {} secrets are shown", forms.len());

    let sentences = include_str!("sentences.txt").lines();
    let changed = sentences.clone().filter(|sentence| {
        let kept = masked(sentence);
        let is_changed = kept != confined_files::composed_name(sentence);
        if is_changed {
            println!("changed: {kept}");
        }
        is_changed
    });
    let changed = changed.count();
    println!("{changed} of {} sentences are changed", sentences.count());
    assert_eq!(shown, 0);
}
