//! What `list_concepts` says when `mentions` or `filter` matched nothing: which part of the
//! question found no node, and a call that would help. Plain `kind`, `domain` and `since`
//! narrowing carries no hint.

use std::collections::HashSet;

use answer_format::collation::compare_text;
use answer_format::number;
use answer_format::whitespace::trim;
use serde::Serialize;
use vault_document::{
    DisplayTitle, LoadedDocument, QueryFilter, ReferenceIndex, is_in_domain, title_terms,
};

const NEAR_TITLES_LISTED: usize = 3;
/// The share of the words of two titles that must be common for one to be named near the other.
const NEAR_TITLE_FLOOR: f64 = 0.3;

#[derive(Serialize)]
pub struct ZeroRowsHint {
    reason: String,
    suggestion: String,
    #[serde(rename = "exampleCall")]
    example_call: ExampleCall,
}

#[derive(Serialize)]
struct ExampleCall {
    tool: &'static str,
    args: ExampleArguments,
}

#[derive(Serialize)]
#[serde(untagged)]
enum ExampleArguments {
    OneRow { limit: u32 },
    ReadSlugs { slugs: Vec<String> },
    NewConcepts { concepts: Vec<ConceptStub> },
}

#[derive(Serialize)]
struct ConceptStub {
    slug: String,
    kind: &'static str,
    title: String,
}

/// The hint for a `filter` that matched no node. A kind or domain the filter requires and no node
/// of the vault carries is named, so the agent sees the filter aimed at something that is not there.
pub fn for_filter(
    filter: &QueryFilter,
    filter_text: &str,
    documents: &[LoadedDocument],
    index: &ReferenceIndex<'_>,
) -> ZeroRowsHint {
    let nodes: Vec<&LoadedDocument> = documents
        .iter()
        .filter(|document| document.frontmatter().truthy("kind").is_some())
        .collect();
    let missing_kinds = absent(filter.required_values("kind"), |kind| {
        nodes.iter().any(|node| {
            let held = node.frontmatter().get("kind");
            held.is_some_and(|held| held.display_text() == kind.to_lowercase())
        })
    });
    let missing_domains = absent(filter.required_values("domain"), |domain| {
        nodes.iter().any(|node| is_in_domain(node, domain, index))
    });
    let example_call = ExampleCall {
        tool: "list_concepts",
        args: ExampleArguments::OneRow { limit: 1 },
    };
    if missing_kinds.is_empty() && missing_domains.is_empty() {
        return ZeroRowsHint {
            reason: format!("list_concepts filter matched 0 rows for filter: {filter_text}"),
            suggestion: "Loosen the filter: drop an AND clause or widen an equality: and retry."
                .to_string(),
            example_call,
        };
    }
    let facts: Vec<String> = missing_kinds
        .iter()
        .map(|kind| format!("kind=\"{kind}\" has 0 nodes in this vault"))
        .chain(
            missing_domains
                .iter()
                .map(|domain| format!("domain=\"{domain}\" has 0 nodes in this vault")),
        )
        .collect();
    ZeroRowsHint {
        reason: format!("list_concepts filter matched 0 rows: {}.", facts.join("; ")),
        suggestion: "Check the census list_concepts returns for the real kind counts, and its domain filter for a domain, before retrying, or add the missing nodes.".to_string(),
        example_call,
    }
}

/// The names, each once and in the order met, that no node carries.
fn absent(wanted: Vec<&str>, is_carried: impl Fn(&str) -> bool) -> Vec<&str> {
    let mut seen = HashSet::new();
    wanted
        .into_iter()
        .filter(|name| seen.insert(*name) && !is_carried(name))
        .collect()
}

/// The hint for `mentions` that no node asked about says. `elsewhere` are the documents of the vault
/// that say it, best first; with none, the titles of `every` document that share words with it.
pub fn for_mentions(
    text: &str,
    elsewhere: &[&LoadedDocument],
    every: &[&LoadedDocument],
) -> ZeroRowsHint {
    if let Some(best) = elsewhere.first() {
        let slugs: Vec<&str> = elsewhere
            .iter()
            .take(NEAR_TITLES_LISTED)
            .map(|document| document.slug())
            .collect();
        return ZeroRowsHint {
            reason: format!("No node this call was narrowed to mentions \"{text}\"."),
            suggestion: format!(
                "{} other note(s) of the vault do: {}. Ask again without kind, domain, since or filter before adding a new one.",
                elsewhere.len(),
                slugs.join(", ")
            ),
            example_call: ExampleCall {
                tool: "get_concepts",
                args: ExampleArguments::ReadSlugs {
                    slugs: vec![best.slug().to_string()],
                },
            },
        };
    }
    let near = near_titles(text, every);
    if let Some(closest) = near.first() {
        let names: Vec<String> = near
            .iter()
            .map(|title| format!("{} ({})", title.title, title.slug))
            .collect();
        return ZeroRowsHint {
            reason: format!("No vault node mentions \"{text}\"."),
            suggestion: format!(
                "Closest existing node(s) by title: {}: confirm this isn't the same concept under a different name before adding a new one.",
                names.join(", ")
            ),
            example_call: ExampleCall {
                tool: "get_concepts",
                args: ExampleArguments::ReadSlugs {
                    slugs: vec![closest.slug.to_string()],
                },
            },
        };
    }
    ZeroRowsHint {
        reason: format!("No vault node mentions \"{text}\", and no similarly-titled node exists."),
        suggestion: "This concept may not be captured in the vault yet: add it if it describes a real capability/element/domain.".to_string(),
        example_call: ExampleCall {
            tool: "add_concepts",
            args: ExampleArguments::NewConcepts {
                concepts: vec![ConceptStub {
                    slug: slug_of_words(text),
                    kind: "element",
                    title: text.to_string(),
                }],
            },
        },
    }
}

struct NearTitle<'a> {
    slug: &'a str,
    title: String,
    score: f64,
}

/// Up to three titles that share at least a third of their words with `query`, closest first.
fn near_titles<'a>(query: &str, candidates: &[&'a LoadedDocument]) -> Vec<NearTitle<'a>> {
    let query_words = title_terms(query);
    if query_words.is_empty() {
        return Vec::new();
    }
    let mut near: Vec<NearTitle<'a>> = candidates
        .iter()
        .filter_map(|document| {
            let title = listed_title(document);
            let title_words = title_terms(&title);
            let shared = query_words.intersection(&title_words).count();
            if shared == 0 {
                return None;
            }
            let all = query_words.union(&title_words).count();
            let score = number::share(shared, all);
            (score >= NEAR_TITLE_FLOOR).then(|| NearTitle {
                slug: document.slug(),
                title,
                score: (score * 1000.0).round() / 1000.0,
            })
        })
        .collect();
    near.sort_by(|left, right| {
        right
            .score
            .total_cmp(&left.score)
            .then_with(|| compare_text(left.slug, right.slug))
    });
    near.truncate(NEAR_TITLES_LISTED);
    near
}

fn listed_title(document: &LoadedDocument) -> String {
    match document.display_title() {
        DisplayTitle::Value(value) => value.display_text(),
        DisplayTitle::Slug(slug) => slug.to_string(),
    }
}

/// A slug an agent could add the missing concept under: lowercase letters, digits and Hangul
/// syllables joined by single hyphens.
fn slug_of_words(text: &str) -> String {
    let lowered = text.to_lowercase();
    let mut slug = String::new();
    let mut separated = false;
    for character in trim(&lowered).chars() {
        let kept = character.is_ascii_lowercase()
            || character.is_ascii_digit()
            || ('\u{ac00}'..='\u{d7a3}').contains(&character);
        if !kept {
            separated = true;
            continue;
        }
        if separated && !slug.is_empty() {
            slug.push('-');
        }
        separated = false;
        slug.push(character);
    }
    if slug.is_empty() {
        "untitled".to_string()
    } else {
        slug
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_slug_keeps_letters_digits_and_hangul_and_joins_the_rest_with_one_hyphen() {
        assert_eq!(slug_of_words("  Issue  Invoice! "), "issue-invoice");
        assert_eq!(
            slug_of_words("\u{c8fc}\u{bb38} \u{ccb4}\u{d06c}"),
            "\u{c8fc}\u{bb38}-\u{ccb4}\u{d06c}"
        );
        assert_eq!(slug_of_words("!!!"), "untitled");
    }
}
