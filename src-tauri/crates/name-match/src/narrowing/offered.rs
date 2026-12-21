//! The offered row: typed words that name filter values. A run of words names a value when it says
//! one of the value's names whole (Hangul composed or decomposed, or the initials of every
//! syllable), or the part of a fixed value's name its sibling values do not share ("7d" of
//! "Last 7d"). Domains are named by their concepts' names; kinds and the fixed values by the names
//! the page shows, which it hands over once per language: no shown word is written here.

use std::collections::HashMap;

use answer_format::whitespace::is_whitespace;

use super::facts::SearchFacts;
use super::filter::{FilterKey, FilterValue, GitMarks, Narrowing};
use crate::hangul::{chosung_key, contains_hangul, is_chosung_query};
use crate::ontology_search::OntologyIndex;
use crate::text::normalize_for_match;

/// The longest run of words one value is looked up by.
const RUN_WORDS_MAX: usize = 8;

/// The names the page shows for the kinds and the fixed values, prepared once per language.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct OfferWords {
    /// By normalised name or name part.
    names: HashMap<String, Vec<FilterValue>>,
    /// By the initials of a Hangul name, spaces dropped.
    initials: HashMap<String, Vec<FilterValue>>,
}

fn words_of(normalised: &str) -> Vec<&str> {
    normalised
        .split(' ')
        .filter(|word| !word.is_empty())
        .collect()
}

/// How many words every list begins, and ends, with alike.
fn shared_ends(lists: &[Vec<&str>]) -> (usize, usize) {
    let Some(shortest) = lists.iter().map(Vec::len).min() else {
        return (0, 0);
    };
    let alike = |at: &dyn Fn(&Vec<&str>) -> Option<String>| {
        let first = lists.first().and_then(at);
        first.is_some() && lists.iter().all(|list| at(list) == first)
    };
    let leading = (0..shortest)
        .take_while(|&index| alike(&|list| list.get(index).map(|word| (*word).to_string())))
        .count();
    let trailing = (0..shortest - leading)
        .take_while(|&index| {
            alike(&|list| {
                list.len()
                    .checked_sub(index + 1)
                    .and_then(|at| list.get(at))
                    .map(|word| (*word).to_string())
            })
        })
        .count();
    (leading, trailing)
}

impl OfferWords {
    /// `named` pairs each kind or fixed value with a name the page shows for it. Domains and
    /// projects named here are left out: a domain is named by its concept.
    pub fn new(named: impl IntoIterator<Item = (FilterValue, String)>) -> Self {
        let mut by_key: Vec<(FilterKey, Vec<(FilterValue, String)>)> = Vec::new();
        for (value, name) in named {
            if matches!(value.key(), FilterKey::Domain | FilterKey::Project) {
                continue;
            }
            let normalised = normalize_for_match(&name);
            if normalised.is_empty() {
                continue;
            }
            let key = value.key();
            match by_key.iter_mut().find(|(held, _)| *held == key) {
                Some((_, values)) => values.push((value, normalised)),
                None => by_key.push((key, vec![(value, normalised)])),
            }
        }
        let mut words = Self::default();
        for (_, values) in &by_key {
            let lists: Vec<Vec<&str>> = values.iter().map(|(_, name)| words_of(name)).collect();
            let (leading, trailing) = if values.len() > 1 {
                shared_ends(&lists)
            } else {
                (0, 0)
            };
            for ((value, name), list) in values.iter().zip(&lists) {
                words.add(name.clone(), value);
                let end = list.len().saturating_sub(trailing);
                if (leading > 0 || trailing > 0)
                    && let Some(part) = list.get(leading..end).filter(|part| !part.is_empty())
                {
                    words.add(part.join(" "), value);
                }
            }
        }
        words
    }

    fn add(&mut self, normalised: String, value: &FilterValue) {
        if contains_hangul(&normalised) {
            push_once(self.initials.entry(chosung_key(&normalised)), value);
        }
        push_once(self.names.entry(normalised), value);
    }

    fn named(&self, run: &str, into: &mut Vec<FilterValue>) {
        let found = self.names.get(run).into_iter().chain(
            is_chosung_query(run)
                .then(|| self.initials.get(&run.replace(' ', "")))
                .flatten(),
        );
        for values in found {
            for value in values {
                if !into.contains(value) {
                    into.push(value.clone());
                }
            }
        }
    }
}

fn push_once(
    entry: std::collections::hash_map::Entry<'_, String, Vec<FilterValue>>,
    value: &FilterValue,
) {
    let values = entry.or_default();
    if !values.contains(value) {
        values.push(value.clone());
    }
}

/// The values the typed words name, and the query left once those words are taken out.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OfferedValues {
    pub values: Vec<FilterValue>,
    /// The other words as typed, one space between each.
    pub rest: String,
}

/// The values `query` names that are not active yet and that Git, where they ask it, can decide;
/// `None` when it names none, or holds `:` or `/`, which a pasted id does.
/// O(w * RUN_WORDS_MAX * (1 + domains * names)) for w words.
pub(crate) fn offered(
    query: &str,
    words: Option<&OfferWords>,
    index: &OntologyIndex,
    facts: &SearchFacts,
    active: &Narrowing,
    git: &GitMarks,
) -> Option<OfferedValues> {
    if query.contains([':', '/']) {
        return None;
    }
    let typed: Vec<&str> = query
        .split(is_whitespace)
        .filter(|word| !word.is_empty())
        .collect();
    let normalised: Vec<String> = typed.iter().map(|word| normalize_for_match(word)).collect();
    let mut values: Vec<FilterValue> = Vec::new();
    let mut rest: Vec<&str> = Vec::new();
    let mut at = 0;
    while at < typed.len() {
        let longest = RUN_WORDS_MAX.min(typed.len() - at);
        let found = (1..=longest).rev().find_map(|length| {
            let run = normalised.get(at..at + length)?.join(" ");
            let mut named = Vec::new();
            if let Some(words) = words {
                words.named(&run, &mut named);
            }
            for &domain in facts.listed_domains() {
                if index
                    .names_at(domain as usize)
                    .is_some_and(|names| names.is_named(&run))
                {
                    named.push(FilterValue::Domain(domain));
                }
            }
            named.retain(|value| !active.values.contains(value) && git.unknown(value).is_none());
            (!named.is_empty()).then_some((length, named))
        });
        match found {
            Some((length, named)) => {
                for value in named {
                    if !values.contains(&value) {
                        values.push(value);
                    }
                }
                at += length;
            }
            None => {
                rest.extend(typed.get(at));
                at += 1;
            }
        }
    }
    (!values.is_empty()).then(|| OfferedValues {
        values,
        rest: rest.join(" "),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::narrowing::filter::{ChangedWindow, ReviewValue};

    fn changed_words(names: [&str; 3]) -> OfferWords {
        OfferWords::new(
            ChangedWindow::ALL
                .into_iter()
                .zip(names)
                .map(|(window, name)| (FilterValue::Changed(window), name.to_string())),
        )
    }

    #[test]
    fn a_window_is_named_by_the_part_its_siblings_do_not_share() {
        let words = changed_words(["Last 1d", "Last 7d", "Last 30d"]);
        let mut named = Vec::new();
        words.named("7d", &mut named);
        assert_eq!(named, [FilterValue::Changed(ChangedWindow::Week)]);
        named.clear();
        words.named("last 30d", &mut named);
        assert_eq!(named, [FilterValue::Changed(ChangedWindow::Month)]);
        named.clear();
        words.named("last", &mut named);
        assert!(named.is_empty());
    }

    #[test]
    fn values_that_share_no_word_are_named_whole_only() {
        let words = OfferWords::new([
            (
                FilterValue::Review(ReviewValue::NotChecked),
                "Not checked yet".to_string(),
            ),
            (
                FilterValue::Review(ReviewValue::Checked),
                "Checked".to_string(),
            ),
        ]);
        let mut named = Vec::new();
        words.named("yet", &mut named);
        assert!(named.is_empty());
        words.named("not checked yet", &mut named);
        assert_eq!(named, [FilterValue::Review(ReviewValue::NotChecked)]);
    }

    #[test]
    fn shared_ends_count_leading_and_trailing_words() {
        let lists = vec![vec!["a", "1", "z"], vec!["a", "22", "z"]];
        assert_eq!(shared_ends(&lists), (1, 1));
        let alone = vec![vec!["a"], vec!["a"]];
        assert_eq!(shared_ends(&alone), (1, 0));
    }
}
