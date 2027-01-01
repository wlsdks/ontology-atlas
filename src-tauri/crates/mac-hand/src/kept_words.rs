//! The words of the hand that a person sees or the disk keeps: what was written, and the names of an app's parts.
//! What may be a secret is masked in them before they stand anywhere. The app itself is given every letter, and
//! so is the agent that wrote them.

use masked_words::{masked, masked_value};
use secret_text::MASK;

const SHORTEST_IN_A_TEXT: usize = 4;

/// The texts of one run that are secrets by their field's name alone, as `swordfish` in `Password`. The app may
/// show one again in another place.
#[derive(Debug, Default)]
pub(crate) struct KeptWords {
    by_their_field: Vec<String>,
}

impl KeptWords {
    /// `text` as it was written into the field `part`.
    pub(crate) fn written(&mut self, part: &str, text: &str) -> String {
        let told = masked_value(part, text);
        let bare = text.trim();
        if told != masked(text) && !bare.is_empty() {
            self.by_their_field.push(bare.to_owned());
        }
        self.told(&told)
    }

    pub(crate) fn told(&self, words: &str) -> String {
        let mut words = words.to_owned();
        for secret in &self.by_their_field {
            // One of a letter or two stands in many a word that says nothing of it.
            if secret.chars().count() >= SHORTEST_IN_A_TEXT || words.trim() == secret {
                words = words.replace(secret, MASK);
            }
        }
        masked(&words)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_text_is_told_by_its_field_and_stays_masked_wherever_the_app_shows_it() {
        let mut words = KeptWords::default();
        assert_eq!(words.written("New reminder", "Milk at 5"), "Milk at 5");
        assert_eq!(words.written("", "Milk"), "Milk");
        assert_eq!(words.told("Milk"), "Milk");
        assert_eq!(words.written("Password", "swordfish"), MASK);
        assert_eq!(words.told("Saved swordfish"), "Saved ••••");
        let token = "sk-madeup0123456789abcdef";
        assert_eq!(words.written("Note", token), MASK);
        assert_eq!(words.told(token), MASK);
    }
}
