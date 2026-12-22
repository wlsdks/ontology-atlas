//! Which wiki pages a source may touch: those that declare it, then those that share its words.
//! Suggestions only, so the model knows which pages to read before it revises anything.

use std::collections::HashMap;
use std::sync::LazyLock;

use answer_format::collation::compare_text;
use answer_format::number;
use answer_format::utf16;
use answer_format::whitespace::trim;
use icu_normalizer::ComposingNormalizerBorrowed;
use regex::Regex;
use vault_document::Document;
use vault_document::frontmatter::Value;

use super::super::ordered_json::Json;
use super::count;
use super::wiki_reader::is_plain_page;

const SUGGESTED_PAGES: usize = 3;
const TERMS_SHOWN: usize = 6;
const TITLE_MAX_CHARS: usize = 200;
const TERM_CHARS: std::ops::RangeInclusive<usize> = 2..=64;
/// A pair of syllables inside a Korean word counts this much of a whole word: particles attach to
/// nouns, so pairs find what exact words miss, and exact words still rank higher.
const PAIR_WEIGHT: f64 = 0.25;
/// Words that say nothing about a topic, the template's own headings among them.
const COMMON_WORDS: [&str; 40] = [
    "a",
    "an",
    "and",
    "are",
    "as",
    "at",
    "be",
    "been",
    "by",
    "can",
    "do",
    "for",
    "from",
    "has",
    "have",
    "in",
    "is",
    "it",
    "its",
    "of",
    "on",
    "or",
    "that",
    "the",
    "their",
    "this",
    "to",
    "was",
    "were",
    "will",
    "with",
    "summary",
    "facts",
    "decisions",
    "open",
    "questions",
    "not",
    "sources",
    "human",
    "note",
];

#[expect(
    clippy::expect_used,
    reason = "the patterns are constants, and every one is compiled by the tests"
)]
fn pattern(source: &str) -> Regex {
    Regex::new(source).expect("a constant pattern")
}

/// Citations and wiki links: addresses, not what a page is about.
static LINKS: LazyLock<Regex> = LazyLock::new(|| pattern(r"\[\[(?:src:)?[^\]]+\]\]"));
static LINK_TARGETS: LazyLock<Regex> = LazyLock::new(|| pattern(r"\]\([^)]*\)"));
static WORDS: LazyLock<Regex> = LazyLock::new(|| pattern(r"[\p{L}\p{N}]+"));
static LETTER: LazyLock<Regex> = LazyLock::new(|| pattern(r"\p{L}"));

/// The distinct terms of a text in first-seen order, each with its weight.
#[derive(Debug, Clone, Default)]
struct Terms {
    order: Vec<String>,
    weights: HashMap<String, f64>,
}

impl Terms {
    fn put(&mut self, term: &str, weight: f64) {
        if self.weights.insert(term.to_string(), weight).is_none() {
            self.order.push(term.to_string());
        }
    }

    /// O(text).
    fn of(text: &str) -> Self {
        let prose = LINKS.replace_all(text, " ");
        let prose = LINK_TARGETS.replace_all(&prose, "]");
        let prose = ComposingNormalizerBorrowed::new_nfkc()
            .normalize(&prose)
            .to_lowercase();
        let mut terms = Self::default();
        for word in WORDS.find_iter(&prose).map(|found| found.as_str()) {
            if !TERM_CHARS.contains(&utf16::len(word))
                || !LETTER.is_match(word)
                || COMMON_WORDS.contains(&word)
            {
                continue;
            }
            terms.put(word, 1.0);
            let syllables: Vec<char> = word.chars().collect();
            if syllables.len() >= 3 && syllables.iter().all(|one| ('가'..='힣').contains(one)) {
                for pair in syllables.windows(2) {
                    let pair: String = pair.iter().collect();
                    if !terms.weights.contains_key(&pair) {
                        terms.put(&pair, PAIR_WEIGHT);
                    }
                }
            }
        }
        terms
    }
}

/// Whether a listed slug is a wiki page a suggestion may name: below `wiki/`, with no hidden,
/// furniture or empty part. Retained answers are named too, though Compile never opens one.
pub(super) fn is_ranked(slug: &str) -> bool {
    is_plain_page(slug) && !slug.ends_with(".md")
}

struct Page {
    slug: String,
    title: String,
    sources: Vec<String>,
    weights: HashMap<String, f64>,
    has_text: bool,
}

/// One page that may hold something the source changes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct RelatedPage {
    pub slug: String,
    pub title: String,
    pub same_source: bool,
    pub matched_terms: Vec<String>,
}

/// The suggestions and what the search covered, so an empty list is not read as "no such page".
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct RelatedPages {
    pub candidates: Vec<RelatedPage>,
    pub searched_pages: usize,
    /// Pages whose text was read; the rest were ranked by title alone.
    pub full_text_pages: usize,
    pub limit: usize,
    pub omitted_matches: usize,
}

impl RelatedPages {
    pub(super) fn to_json(&self) -> Json {
        let candidates = self
            .candidates
            .iter()
            .map(|page| {
                Json::object(vec![
                    ("slug", Json::str(&page.slug)),
                    ("title", Json::str(&page.title)),
                    ("sameSource", Json::Bool(page.same_source)),
                    (
                        "matchedTerms",
                        Json::Array(
                            page.matched_terms
                                .iter()
                                .map(|term| Json::str(term))
                                .collect(),
                        ),
                    ),
                ])
            })
            .collect();
        Json::object(vec![
            ("candidates", Json::Array(candidates)),
            ("searchedPages", count(self.searched_pages)),
            ("fullTextPages", count(self.full_text_pages)),
            ("limit", count(self.limit)),
            ("omittedMatches", count(self.omitted_matches)),
        ])
    }
}

/// Every page of the folder, ready to be ranked against a source. Built once a turn, at its
/// first source read: O(text of every page).
#[derive(Default)]
pub(super) struct PageIndex {
    pages: Vec<Page>,
    /// In how many pages each term appears.
    frequencies: HashMap<String, usize>,
}

/// The sources a page declares.
fn declared_sources(document: &Document) -> Vec<String> {
    match document.frontmatter().get("sources") {
        Some(Value::List(items)) => items.iter().map(|item| trim(item).to_string()).collect(),
        Some(Value::Text(text)) => vec![trim(text).to_string()],
        _ => Vec::new(),
    }
}

impl PageIndex {
    /// Adds a page; `text` is `None` when it could not be read.
    pub(super) fn add(&mut self, slug: &str, title: &str, text: Option<&str>) {
        let (sources, terms) = match text {
            Some(text) => {
                let document = Document::from_text(text);
                (declared_sources(&document), Terms::of(&document.body()))
            }
            None => (Vec::new(), Terms::of(title)),
        };
        let mut weights = terms.weights;
        for (term, weight) in Terms::of(title).weights {
            *weights.entry(term).or_insert(0.0) += weight * 2.0;
        }
        for term in weights.keys() {
            *self.frequencies.entry(term.clone()).or_insert(0) += 1;
        }
        self.pages.push(Page {
            slug: slug.to_string(),
            title: title.to_string(),
            sources,
            weights,
            has_text: text.is_some(),
        });
    }

    /// O(pages x terms of the source).
    pub(super) fn search(&self, source_path: &str, source_text: &str) -> RelatedPages {
        struct Ranked<'a> {
            page: &'a Page,
            same_source: bool,
            matched: Vec<(&'a str, f64)>,
            score: f64,
        }
        let query = Terms::of(&Document::from_text(source_text).body());
        let total = self.pages.len();
        let mut ranked: Vec<Ranked<'_>> = self
            .pages
            .iter()
            .map(|page| {
                let mut matched: Vec<(&str, f64)> = query
                    .order
                    .iter()
                    .filter_map(|term| {
                        let (term, weight) = page.weights.get_key_value(term)?;
                        let asked = query.weights.get(term)?;
                        let in_pages = self.frequencies.get(term).copied().unwrap_or(1);
                        let rarity =
                            (1.0 + number::of_count(total) / number::of_count(in_pages)).ln();
                        Some((term.as_str(), asked * weight * rarity))
                    })
                    .collect();
                matched.sort_by(|a, b| b.1.total_cmp(&a.1).then_with(|| compare_text(a.0, b.0)));
                let sum: f64 = matched.iter().map(|(_, score)| score).sum();
                Ranked {
                    page,
                    same_source: page.sources.iter().any(|source| source == source_path),
                    matched,
                    score: sum / number::of_count(page.weights.len().max(16)).sqrt(),
                }
            })
            .filter(|ranked| ranked.same_source || ranked.score > 0.0)
            .collect();
        ranked.sort_by(|a, b| {
            b.same_source
                .cmp(&a.same_source)
                .then_with(|| b.score.total_cmp(&a.score))
                .then_with(|| compare_text(&a.page.slug, &b.page.slug))
        });
        RelatedPages {
            omitted_matches: ranked.len().saturating_sub(SUGGESTED_PAGES),
            candidates: ranked
                .iter()
                .take(SUGGESTED_PAGES)
                .map(|ranked| RelatedPage {
                    slug: ranked.page.slug.clone(),
                    title: utf16::prefix(&ranked.page.title, TITLE_MAX_CHARS).to_string(),
                    same_source: ranked.same_source,
                    matched_terms: ranked
                        .matched
                        .iter()
                        .take(TERMS_SHOWN)
                        .map(|(term, _)| (*term).to_string())
                        .collect(),
                })
                .collect(),
            searched_pages: total,
            full_text_pages: self.pages.iter().filter(|page| page.has_text).count(),
            limit: SUGGESTED_PAGES,
        }
    }
}
