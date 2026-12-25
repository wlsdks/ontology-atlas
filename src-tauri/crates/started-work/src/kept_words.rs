//! What a task was, in the few words that outlive the app.

use secret_text::mask_secrets;

use crate::branch_name::{beginning_of, sentences, words};

/// The most of a sentence, or of a name a person gave, that is written to the disk.
const LONGEST: usize = 80;

/// The first sentence of `message` that says something, without a greeting and with secrets masked.
/// Masked before anything is cut, since half a secret looks like none.
pub(crate) fn what_it_was(message: &str) -> String {
    let message = beginning_of(&mask_secrets(message));
    let said = sentences(&message)
        .into_iter()
        .find(|sentence| !words(sentence).is_empty());
    shortened(said.unwrap_or_default())
}

/// The name a person gave a task; `None` where nothing is left of it, which gives it back its own.
pub(crate) fn given_name(typed: &str) -> Option<String> {
    let name = shortened(&mask_secrets(typed));
    (!name.is_empty()).then_some(name)
}

/// One line of at most [`LONGEST`] characters.
fn shortened(text: &str) -> String {
    let line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let Some((end, _)) = line.char_indices().nth(LONGEST - 1) else {
        return line;
    };
    if line.chars().count() == LONGEST {
        return line;
    }
    let start = line.get(..end).unwrap_or_default().trim_end();
    format!("{start}…")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_first_sentence_stays_and_no_secret_in_it() {
        for (message, kept) in [
            (
                "안녕! 결제 화면을 고쳐 줘. 비밀 이야기는 여기",
                "결제 화면을 고쳐 줘",
            ),
            ("fix  the\tREADME.md now\nsecond", "fix the README.md now"),
            ("--token hunter2 is refused", "token •••• is refused"),
            (
                "use API_KEY=hunter2 for login. then rest",
                "use API_KEY=•••• for login",
            ),
            ("[Image #1] ... \n고쳐 줘", "고쳐 줘"),
            (" ", ""),
        ] {
            assert_eq!(what_it_was(message), kept, "{message}");
        }
    }

    #[test]
    fn a_long_sentence_is_cut_after_its_secret_is_masked() {
        let kept = what_it_was(&format!("{} API_KEY=hunter2", "가".repeat(68)));
        assert_eq!(kept.chars().count(), 80);
        assert!(!kept.contains("hunter"), "{kept}");
        let whole = "나".repeat(80);
        assert_eq!(what_it_was(&whole), whole);
    }

    #[test]
    fn a_name_of_nothing_is_none() {
        assert_eq!(given_name(" \n"), None);
        assert_eq!(given_name(" 결제\n고치기 ").as_deref(), Some("결제 고치기"));
    }
}
