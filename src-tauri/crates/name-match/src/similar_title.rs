//! The near-title warning while a person types a new node's title: the one existing node of the
//! same kind whose title, or another name it is shown by, is equal after normalisation (score 1) or
//! shares enough words (the Jaccard index of the two sets of words). Same-named nodes of different kinds are legitimate.
//!
//! This is the editor's rule, not the near titles `list_concepts` offers for a filter that matched
//! nothing, which floor at 0.3 and list three; the two answer different questions.

use std::collections::HashSet;

use answer_format::number;
use answer_format::whitespace::collapse_whitespace;
use icu_properties::CodePointMapData;
use icu_properties::props::{GeneralCategory, GeneralCategoryGroup};

use crate::Stopped;
use crate::ontology_search::NODES_PER_CANCELLATION_CHECK;

/// Higher than the read hint's 0.3: this warns while the person types, and false alarms teach
/// people to ignore it.
pub const DEFAULT_MIN_SCORE: f64 = 0.6;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SimilarNodeCandidate {
    pub slug: String,
    pub title: String,
    pub kind: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SimilarNodeMatch {
    /// The candidate's position in the input.
    pub candidate: usize,
    /// 1 for an equal title after normalisation, otherwise the share of words in common.
    pub score: f64,
}

pub(crate) fn is_word_character(character: char) -> bool {
    let category = CodePointMapData::<GeneralCategory>::new().get(character);
    GeneralCategoryGroup::Letter.contains(category)
        || GeneralCategoryGroup::Number.contains(category)
}

/// Runs of letters and digits of any script (`\p{L}` and `\p{N}`) of the lower-cased text.
fn words(text: &str) -> HashSet<String> {
    text.to_lowercase()
        .split(|character: char| !is_word_character(character))
        .filter(|word| !word.is_empty())
        .map(str::to_string)
        .collect()
}

fn normalize_title(text: &str) -> String {
    collapse_whitespace(&text.to_lowercase())
}

/// The title being typed, made ready once for every candidate name.
struct TypedTitle {
    normalized: String,
    words: HashSet<String>,
}

impl TypedTitle {
    fn new(title: &str) -> Self {
        Self {
            normalized: normalize_title(title),
            words: words(title),
        }
    }

    /// 1 for the same title after normalisation, otherwise the share of words in common.
    fn similarity(&self, name: &str) -> f64 {
        if normalize_title(name) == self.normalized {
            return 1.0;
        }
        let words = words(name);
        let shared = self.words.intersection(&words).count();
        if shared == 0 {
            return 0.0;
        }
        number::share(shared, self.words.len() + words.len() - shared)
    }
}

/// The single highest-scoring close match of the same `kind` for the title being typed, the first
/// one on a tie; an exact match always counts, partial overlap must reach `min_score`. O(n * w)
/// for n candidates of w words.
pub fn find_similar_node_by_title(
    title: &str,
    kind: &str,
    candidates: &[SimilarNodeCandidate],
    exclude_slug: Option<&str>,
    min_score: f64,
) -> Option<SimilarNodeMatch> {
    find_similar_node_by_title_until(title, kind, candidates, exclude_slug, min_score, || false)
        .unwrap_or(None)
}

/// [`find_similar_node_by_title`], asking `is_cancelled` before every
/// [`NODES_PER_CANCELLATION_CHECK`] candidates; [`Stopped`] once it answers true.
pub fn find_similar_node_by_title_until(
    title: &str,
    kind: &str,
    candidates: &[SimilarNodeCandidate],
    exclude_slug: Option<&str>,
    min_score: f64,
    is_cancelled: impl FnMut() -> bool,
) -> Result<Option<SimilarNodeMatch>, Stopped> {
    let excluded = exclude_slug.filter(|slug| !slug.is_empty());
    let named = candidates.iter().map(|candidate| {
        let title = (excluded != Some(candidate.slug.as_str())).then_some(candidate.title.as_str());
        (candidate.kind.as_str(), title)
    });
    closest_name_until(title, kind, named, min_score, is_cancelled)
}

/// The rule itself, over each candidate's kind and names: a candidate scores as its closest name.
pub(crate) fn closest_name_until<'a, Names>(
    title: &str,
    kind: &str,
    candidates: impl Iterator<Item = (&'a str, Names)>,
    min_score: f64,
    mut is_cancelled: impl FnMut() -> bool,
) -> Result<Option<SimilarNodeMatch>, Stopped>
where
    Names: IntoIterator<Item = &'a str>,
{
    let typed = TypedTitle::new(title);
    if typed.normalized.is_empty() || kind.is_empty() {
        return Ok(None);
    }
    let mut best: Option<SimilarNodeMatch> = None;
    for (position, (candidate_kind, names)) in candidates.enumerate() {
        if position % NODES_PER_CANCELLATION_CHECK == 0 && is_cancelled() {
            return Err(Stopped);
        }
        if candidate_kind != kind {
            continue;
        }
        let score = names
            .into_iter()
            .map(|name| typed.similarity(name))
            .fold(0.0, f64::max);
        if score == 0.0 || (score < 1.0 && score < min_score) {
            continue;
        }
        if best.as_ref().is_none_or(|held| score > held.score) {
            best = Some(SimilarNodeMatch {
                candidate: position,
                score,
            });
        }
        // Nothing beats the same title, and the first of a tie wins.
        if score >= 1.0 {
            break;
        }
    }
    Ok(best)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn candidate(slug: &str, title: &str, kind: &str) -> SimilarNodeCandidate {
        SimilarNodeCandidate {
            slug: slug.into(),
            title: title.into(),
            kind: kind.into(),
        }
    }

    #[test]
    fn an_equal_title_of_the_same_kind_wins_and_other_kinds_never_count() {
        let held = [
            candidate("a", "Order  Flow", "domain"),
            candidate("b", "order flow", "capability"),
            candidate("c", "Order flow review", "capability"),
        ];
        let found =
            find_similar_node_by_title(" ORDER flow", "capability", &held, None, DEFAULT_MIN_SCORE);
        assert_eq!(
            found,
            Some(SimilarNodeMatch {
                candidate: 1,
                score: 1.0
            })
        );
        let excluded = find_similar_node_by_title(
            "order flow",
            "capability",
            &held,
            Some("b"),
            DEFAULT_MIN_SCORE,
        );
        assert_eq!(excluded.map(|found| found.candidate), Some(2));
    }

    #[test]
    fn the_first_of_two_equal_titles_wins_over_a_later_one() {
        let held = [
            candidate("near", "Order flow review", "domain"),
            candidate("first", "order flow", "domain"),
            candidate("second", "Order Flow", "domain"),
        ];
        let found = find_similar_node_by_title("Order flow", "domain", &held, None, 0.6);
        assert_eq!(
            found,
            Some(SimilarNodeMatch {
                candidate: 1,
                score: 1.0
            })
        );
    }

    #[test]
    fn hangul_words_are_words() {
        // "order cancel" and "order cancel policy".
        let held = [candidate(
            "a",
            "\u{c8fc}\u{bb38} \u{cde8}\u{c18c} \u{c815}\u{cc45}",
            "capability",
        )];
        let found = find_similar_node_by_title(
            "\u{c8fc}\u{bb38} \u{cde8}\u{c18c}",
            "capability",
            &held,
            None,
            DEFAULT_MIN_SCORE,
        );
        assert_eq!(found.map(|found| found.score), Some(2.0 / 3.0));
    }
}
