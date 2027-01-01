//! The words of the hand that a person sees or the disk keeps: what was written, and the names of an app's parts.
//! What may be a secret is masked in them before they stand anywhere. The app itself is given every letter, and
//! so is the agent that wrote them.

use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use masked_words::{masked, masked_value, taken_out};
use secret_text::MASK;

const SHORTEST_IN_A_TEXT: usize = 4;

/// The secrets of what was written in one conversation, the longest first: `swordfish` is one only by its field's
/// name, `Password`, and the app may show it again in another place. Its turns hold the same ones. In memory alone.
#[derive(Clone, Debug, Default)]
pub(crate) struct KeptWords {
    secrets: Arc<Mutex<Vec<String>>>,
}

impl KeptWords {
    /// `text` as it is written into the field `part`.
    pub(crate) fn written(&self, part: &str, text: &str) -> String {
        let told = masked_value(part, text);
        let mut secrets = self.secrets();
        for taken in taken_out(text, &told) {
            let lines = taken.lines().map(str::trim);
            for one in lines.filter(|one| !one.is_empty()).chain([taken.as_str()]) {
                if !secrets.iter().any(|known| known == one) {
                    secrets.push(one.to_owned());
                }
            }
        }
        // `swordfish-blue` before `swordfish`, which would leave its end.
        secrets.sort_by_key(|one| std::cmp::Reverse(one.len()));
        drop(secrets);
        self.told(&told)
    }

    /// What an app's part named `part` holds.
    pub(crate) fn held(&self, part: &str, value: &str) -> String {
        self.told(&masked_value(part, value))
    }

    pub(crate) fn told(&self, words: &str) -> String {
        let mut words = words.to_owned();
        for secret in self.secrets().iter() {
            // One of a letter or two stands in many a word that says nothing of it.
            if secret.chars().count() >= SHORTEST_IN_A_TEXT || words.trim() == secret {
                words = words.replace(secret, MASK);
            }
        }
        masked(&words)
    }

    fn secrets(&self) -> MutexGuard<'_, Vec<String>> {
        self.secrets.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_text_is_told_by_its_field_and_stays_masked_wherever_the_app_shows_it() {
        let words = KeptWords::default();
        assert_eq!(words.written("New reminder", "Milk at 5"), "Milk at 5");
        assert_eq!(words.written("", "Milk"), "Milk");
        assert_eq!(words.told("Milk"), "Milk");
        assert_eq!(words.written("Password", "swordfish"), MASK);
        assert_eq!(words.told("Saved swordfish"), "Saved ••••");
        let token = "sk-madeup0123456789abcdef";
        assert_eq!(words.written("Note", token), MASK);
        assert_eq!(words.told(token), MASK);
    }

    #[test]
    fn a_passphrase_goes_whole_and_the_longer_of_two_secrets_first() {
        let words = KeptWords::default();
        let passphrase = "correct horse battery staple";
        assert_eq!(words.written("Passphrase", passphrase), MASK);
        assert_eq!(words.told(&format!("Saved {passphrase}")), "Saved ••••");
        words.written("Password", "swordfish");
        words.written("Password", "swordfish-blue");
        assert_eq!(words.told("Saved swordfish-blue"), "Saved ••••");
    }

    #[test]
    fn a_secret_inside_a_text_is_known_again_alone() {
        let words = KeptWords::default();
        assert_eq!(
            words.written("Note", "password: swordfish"),
            "password: ••••"
        );
        assert_eq!(words.told("swordfish"), MASK);
        assert_eq!(words.told("password"), "password");
    }
}
