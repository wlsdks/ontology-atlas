//! Which words of a question each source holds, found as the desk finds them, for a rule that must
//! hear of one shared word rather than rank the best passages.

use super::SourcePassage;
use super::terms::{Term, question_terms};

/// Words that ask or join and name nothing, past the ones the desk leaves out of its own search.
const ASKING_WORDS: &[&str] = &[
    "after",
    "all",
    "any",
    "been",
    "before",
    "could",
    "get",
    "gets",
    "go",
    "had",
    "has",
    "have",
    "if",
    "into",
    "long",
    "many",
    "much",
    "must",
    "often",
    "our",
    "should",
    "take",
    "takes",
    "that",
    "their",
    "there",
    "they",
    "us",
    "we",
    "will",
    "would",
    "you",
    "your",
    "까지",
    "되나",
    "되나요",
    "며칠",
    "며칠까지",
    "무엇인가요",
    "안에",
    "어떤",
    "얼마부터",
    "얼마인가요",
    "있나",
    "있나요",
    "있어",
    "하나요",
    "해야",
];
/// The endings that make one English word several: `approves` and `approve` ask about one thing.
const ENDINGS: &[&str] = &["ing", "ed", "es", "s", "e"];
const STEM_AT_LEAST: usize = 4;

/// The words of one question that say what it is about, ready to be looked for.
pub struct AskedWords(Vec<Term>);

impl AskedWords {
    /// A question of asking words alone is looked for by them.
    pub fn of(question: &str) -> Self {
        let mut words = question_terms(question);
        if words.iter().any(|word| !is_asking(word)) {
            words.retain(|word| !is_asking(word));
        }
        Self(words.iter().map(|word| Term::new(stem_of(word))).collect())
    }

    /// The question holds no word to look for.
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// Which of its words the passages hold, in the order of the question. One line that holds a
    /// word is enough, whatever else the source says. O(P × T × L) for P passages of length L and T
    /// words.
    pub fn held_by(&self, passages: &[SourcePassage]) -> Box<[bool]> {
        self.0
            .iter()
            .map(|word| {
                passages
                    .iter()
                    .any(|passage| word.matched_length(&passage.words) > 0)
            })
            .collect()
    }
}

fn is_asking(word: &str) -> bool {
    ASKING_WORDS.contains(&word)
}

/// An English word without its ending; any other word whole, since a Hangul one is matched by its
/// leading pieces already.
fn stem_of(word: &str) -> &str {
    if !word.bytes().all(|byte| byte.is_ascii_lowercase()) || word.ends_with("ss") {
        return word;
    }
    ENDINGS
        .iter()
        .filter_map(|ending| word.strip_suffix(ending))
        .find(|stem| stem.len() >= STEM_AT_LEAST)
        .unwrap_or(word)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn held(question: &str, lines: &[&str]) -> Vec<bool> {
        let passages: Vec<SourcePassage> = lines
            .iter()
            .map(|line| SourcePassage::new("l1".into(), (*line).to_string(), false))
            .collect();
        AskedWords::of(question).held_by(&passages).into_vec()
    }

    #[test]
    fn a_word_is_held_by_any_one_line_in_whatever_form_it_is_written() {
        let asked = "환불은 며칠 안에 끝나나요?";
        assert_eq!(held(asked, &["간판을 닦는다.", "환불 기한"]), [true, false]);
        assert_eq!(
            held("Who approves refunds?", &["May approve a refund"]),
            [true, true]
        );
        assert_eq!(
            held("How many scales are there?", &["A second scale"]),
            [true]
        );
        assert_eq!(held("Which class?", &["The clause"]), [false]);
    }

    #[test]
    fn asking_words_are_looked_for_only_when_the_question_has_no_other() {
        assert_eq!(
            held("How long does it take?", &["Do not take this"]),
            [false, true]
        );
        assert_eq!(held("How long is a refund?", &["A long day"]), [false]);
        assert!(AskedWords::of("왜?").is_empty());
    }
}
