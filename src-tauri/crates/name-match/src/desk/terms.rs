//! A question's terms and how much of each a passage holds.

use icu_normalizer::ComposingNormalizerBorrowed;
use memchr::memmem::Finder;

use crate::similar_title::is_word_character;
use crate::text::nfc;

/// Function words and question words, English and Korean: they ask, they do not say what about.
const STOP_WORDS: &[&str] = &[
    "a",
    "an",
    "and",
    "are",
    "as",
    "at",
    "be",
    "by",
    "can",
    "did",
    "do",
    "does",
    "for",
    "from",
    "how",
    "in",
    "is",
    "it",
    "of",
    "on",
    "or",
    "the",
    "this",
    "to",
    "was",
    "were",
    "what",
    "when",
    "where",
    "which",
    "who",
    "why",
    "with",
    "about",
    "어떻게",
    "얼마",
    "얼마나",
    "언제",
    "언제까지",
    "어디",
    "어디서",
    "어느",
    "무엇",
    "무슨",
    "뭐",
    "왜",
    "누가",
    "누구",
];

/// `String.prototype.normalize("NFKC")`.
pub(super) fn nfkc(text: &str) -> String {
    ComposingNormalizerBorrowed::new_nfkc()
        .normalize(text)
        .into_owned()
}

/// The words of a question that say what it is about: NFKC, lower case, each run of letters and
/// digits longer than one UTF-16 unit and not a stop word, first appearance first. O(question).
pub fn question_terms(question: &str) -> Vec<String> {
    let lower = nfkc(question).to_lowercase();
    let mut terms: Vec<String> = Vec::new();
    for term in lower
        .split(|character: char| !is_word_character(character))
        .filter(|term| term.encode_utf16().nth(1).is_some() && !STOP_WORDS.contains(term))
    {
        if !terms.iter().any(|seen| seen == term) {
            terms.push(term.to_string());
        }
    }
    terms
}

/// A Hangul term of three syllables or more: a particle may change its ending.
fn is_hangul_stem_term(term: &str) -> bool {
    term.chars().count() >= 3
        && term
            .chars()
            .all(|syllable| ('가'..='힣').contains(&syllable))
}

/// One term as a question searches with it: the whole term, and for a Hangul stem term its
/// leading pieces of two syllables or more, longest first.
pub(super) struct Term {
    /// UTF-16 units of the whole term.
    length: usize,
    /// The whole term, then each leading piece; with each, its UTF-16 length.
    pieces: Vec<(Finder<'static>, usize)>,
}

impl Term {
    pub(super) fn new(term: &str) -> Self {
        let length = term.encode_utf16().count();
        let mut pieces = vec![(Finder::new(term.as_bytes()).into_owned(), length)];
        if is_hangul_stem_term(term) {
            // Hangul syllables are one UTF-16 unit and three UTF-8 bytes each.
            for syllables in (2..length).rev() {
                let stem = term.get(..syllables * 3).unwrap_or_default();
                pieces.push((Finder::new(stem.as_bytes()).into_owned(), syllables));
            }
        }
        Self { length, pieces }
    }

    pub(super) fn length(&self) -> usize {
        self.length
    }

    /// How much of the term `lower` holds, in UTF-16 units from its start: the whole term, or a
    /// Hangul stem term's longest leading piece; 0 for none. O(pieces × text).
    pub(super) fn matched_length(&self, lower: &str) -> usize {
        self.pieces
            .iter()
            .find(|(finder, _)| finder.find(lower.as_bytes()).is_some())
            .map_or(0, |&(_, length)| length)
    }
}

/// What of `term` the lowered text holds: the whole term, or for a Hangul stem term its longest
/// leading piece of two syllables or more, since a particle or ending changes only the end.
/// `None` when nothing matched. O(term × text).
pub fn matched_term_piece<'a>(lower: &str, term: &'a str) -> Option<&'a str> {
    if lower.contains(term) {
        return Some(term);
    }
    if !is_hangul_stem_term(term) {
        return None;
    }
    let syllables = term.chars().count();
    (2..syllables)
        .rev()
        .filter_map(|length| term.get(..length * 3))
        .find(|stem| lower.contains(stem))
}

/// What a row marks in `text` for `terms`: each term's matched piece (`matched_term_piece`) in the
/// lowered text, once each, in term order. The row marks every place each piece appears in the
/// sentence it shows. O(terms × term × text).
pub fn matched_pieces(text: &str, terms: &[String]) -> Vec<String> {
    let lower = text.to_lowercase();
    let mut pieces: Vec<String> = Vec::new();
    for term in terms.iter().filter(|term| !term.is_empty()) {
        if let Some(piece) = matched_term_piece(&lower, term)
            && !pieces.iter().any(|kept| kept == piece)
        {
            pieces.push(piece.to_string());
        }
    }
    pieces
}

/// Where `[[src:sources/<path>#<anchor>]]` begins and ends at `start`, with its path and anchor.
pub(super) fn citation_at(text: &str, start: usize) -> Option<(usize, &str, &str)> {
    let rest = text.get(start..)?.strip_prefix("[[src:")?;
    let path_end = rest.find([']', '#'])?;
    let path = rest.get(..path_end)?;
    if path.len() <= "sources/".len() || !path.starts_with("sources/") {
        return None;
    }
    let after_path = rest.get(path_end..)?.strip_prefix('#')?;
    let anchor_end = after_path.find(']')?;
    if anchor_end == 0 || !after_path.get(anchor_end..)?.starts_with("]]") {
        return None;
    }
    let anchor = after_path.get(..anchor_end)?;
    let consumed = "[[src:".len() + path_end + 1 + anchor_end + 2;
    Some((start + consumed, path, anchor))
}

/// Every citation the text makes, in order, as `matchAll` finds them, each path composed (NFC).
pub(super) fn citations(text: &str) -> Vec<(String, &str)> {
    let mut found = Vec::new();
    let mut at = 0;
    while let Some(offset) = text.get(at..).and_then(|rest| rest.find("[[src:")) {
        let start = at + offset;
        match citation_at(text, start) {
            Some((end, path, anchor)) => {
                found.push((nfc(path), anchor));
                at = end;
            }
            None => at = start + 1,
        }
    }
    found
}

/// A passage's words as a question matches them: citations become a space, then a link keeps its
/// text and drops its target (`](…)` becomes `]`), then NFKC and lower case. O(text).
pub(super) fn searchable_words(text: &str) -> String {
    nfkc(&without_link_targets(&without_citations(text, " "))).to_lowercase()
}

/// `text` with each citation `matchAll` finds replaced by `with`.
pub(super) fn without_citations(text: &str, with: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut copied = 0;
    let mut at = 0;
    while let Some(offset) = text.get(at..).and_then(|rest| rest.find("[[src:")) {
        let start = at + offset;
        match citation_at(text, start) {
            Some((end, _, _)) => {
                out.push_str(text.get(copied..start).unwrap_or_default());
                out.push_str(with);
                copied = end;
                at = end;
            }
            None => at = start + 1,
        }
    }
    out.push_str(text.get(copied..).unwrap_or_default());
    out
}

/// `text.replace(/\]\([^)]*\)/g, ']')`.
fn without_link_targets(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut copied = 0;
    let mut at = 0;
    while let Some(offset) = text.get(at..).and_then(|rest| rest.find("](")) {
        let start = at + offset;
        match text.get(start + 2..).and_then(|target| target.find(')')) {
            Some(close) => {
                out.push_str(text.get(copied..=start).unwrap_or_default());
                copied = start + 2 + close + 1;
                at = copied;
            }
            None => at = start + 1,
        }
    }
    out.push_str(text.get(copied..).unwrap_or_default());
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn terms_drop_question_words_single_letters_and_repeats() {
        assert_eq!(
            question_terms("What is the Refund, refund? a 왜 배송"),
            ["refund", "배송"]
        );
        assert_eq!(question_terms("ＲＥＦＵＮＤ"), ["refund"]);
        assert!(question_terms("   ").is_empty());
    }

    #[test]
    fn a_hangul_stem_term_matches_by_its_longest_leading_piece() {
        assert_eq!(
            matched_term_piece("배송지연이 있었다", "배송지연을"),
            Some("배송지연")
        );
        assert_eq!(matched_term_piece("지연", "배송지연을"), None);
        assert_eq!(matched_term_piece("refunds", "refund"), Some("refund"));
        assert_eq!(Term::new("배송지연을").matched_length("배송이"), 2);
    }

    #[test]
    fn citations_and_link_targets_are_not_a_passages_words() {
        let text = "Refund [[src:sources/a.md#l2]] see [guide](https://x.test/refund) Ⅻ";
        assert_eq!(searchable_words(text), "refund   see [guide] xii");
        assert_eq!(citations(text), [("sources/a.md".to_string(), "l2")]);
        assert!(
            citations("[[src:notes/a.md#l2]] [[src:sources/#l2]] [[src:sources/a#]]").is_empty()
        );
    }
}
