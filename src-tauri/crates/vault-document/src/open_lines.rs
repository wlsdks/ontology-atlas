//! What a vault's concept documents say in prose that they do not know, by domain: the paragraphs
//! of each uncertainty section and its open questions (`open_prose` says which lines). A Wiki
//! without a source shows them, so a person can tell which file to bring; nothing here writes.
//!
//! The files, and what is skipped or counted unreadable, are the Unknowns reader's
//! (`recorded_unknowns`), whose rows and counts these lines do not enter.

use std::collections::HashMap;

use confined_files::{VaultRoot, utf16_order};
use serde::Serialize;

use crate::for_you::{concept_name_in, stated};
use crate::recorded_unknowns::{DocumentUnknowns, WIKI_FOLDER, read_concept, walk_concepts};
use crate::uncertainty_items::open_prose;

const DOMAIN_KIND: &str = "domain";

/// One line of a document's uncertainty section.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OpenLine {
    /// The document's slug, `/` separated on every system.
    pub slug: String,
    /// What the map calls the document, in the reader's language.
    pub concept: String,
    /// The 1-based line of the file the statement starts on.
    pub line: usize,
    /// The document's own words, kept on one line.
    pub statement: String,
    /// The heading of the section it stands under, as written.
    pub section: String,
}

/// A domain document, by the name the map gives it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct NamedDomain {
    pub slug: String,
    pub name: String,
}

/// A domain's lines: the domain document's own, then by document and line.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OpenDomain {
    /// `None` for lines whose document names no domain of the vault.
    pub domain: Option<NamedDomain>,
    pub lines: Vec<OpenLine>,
}

/// Every open line of a vault: the domain with the most first, ties by name, lines without a
/// domain last; and how many concept documents were read and how many could not be.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenLines {
    pub domains: Vec<OpenDomain>,
    pub documents_read: usize,
    pub documents_unreadable: usize,
}

/// What one concept document adds.
struct ConceptLines {
    slug: String,
    name: String,
    /// Whether it is a domain itself, which its own lines then belong to.
    is_domain: bool,
    domain: Option<String>,
    lines: Vec<OpenLine>,
}

/// The open lines of the vault at `root`, each document and domain named in `locale` (`en`, `ko`,
/// ...). A file that cannot be read is counted, never a failure of the call.
///
/// One walk and one read of each file: O(the documents' bytes + L log L) for L lines.
pub fn open_lines(root: &VaultRoot, locale: &str) -> OpenLines {
    let listing = root.markdown_listing();
    by_domain(walk_concepts(root, &listing, |slug, bytes| {
        concept_lines(slug, bytes, locale)
    }))
}

/// `open_lines` of notes a caller holds as text, each beside its slug: the faked app of the browser
/// specs and `pnpm ui:look`, which have no folder to walk.
pub fn open_lines_in(notes: Vec<(String, String)>, locale: &str) -> OpenLines {
    by_domain(
        notes
            .into_iter()
            .filter(|(slug, _)| !slug.starts_with(WIKI_FOLDER))
            .map(|(slug, text)| concept_lines(&slug, text.into_bytes(), locale)),
    )
}

fn last_part(slug: &str) -> &str {
    slug.rsplit('/').next().unwrap_or(slug)
}

fn concept_lines(slug: &str, bytes: Vec<u8>, locale: &str) -> DocumentUnknowns<ConceptLines> {
    read_concept(bytes, |concept| {
        let name = concept_name_in(concept.frontmatter, locale)
            .unwrap_or_else(|| last_part(slug).to_string());
        let open = open_prose(concept.kind, concept.body, concept.first_line);
        let lines = open.map_or_default(|open| {
            open.lines
                .into_iter()
                .map(|(line, statement)| OpenLine {
                    slug: slug.to_string(),
                    concept: name.clone(),
                    line,
                    statement,
                    section: open.heading.to_string(),
                })
                .collect()
        });
        ConceptLines {
            slug: slug.to_string(),
            is_domain: concept.kind == DOMAIN_KIND,
            domain: stated(concept.frontmatter, "domain").map(str::to_string),
            name,
            lines,
        }
    })
}

/// The slug of the domain `concept` belongs to: itself, or the one its `domain` names by slug or by
/// a bare name under `domains/`; `None` when the vault has no such domain.
fn domain_of(concept: &ConceptLines, names: &HashMap<String, String>) -> Option<String> {
    if concept.is_domain {
        return Some(concept.slug.clone());
    }
    let reference = concept.domain.as_deref()?;
    if names.contains_key(reference) {
        return Some(reference.to_string());
    }
    let under_domains = format!("domains/{reference}");
    names.contains_key(&under_domains).then_some(under_domains)
}

fn by_domain(read: impl IntoIterator<Item = DocumentUnknowns<ConceptLines>>) -> OpenLines {
    let mut answer = OpenLines::default();
    let mut concepts = Vec::new();
    let mut names = HashMap::new();
    for document in read {
        match document {
            DocumentUnknowns::Concept(concept) => {
                answer.documents_read += 1;
                if concept.is_domain {
                    names.insert(concept.slug.clone(), concept.name.clone());
                }
                concepts.push(concept);
            }
            DocumentUnknowns::Unreadable => answer.documents_unreadable += 1,
            DocumentUnknowns::Gone | DocumentUnknowns::NotAConcept => {}
        }
    }
    let mut grouped: HashMap<Option<String>, Vec<OpenLine>> = HashMap::new();
    for concept in concepts {
        if concept.lines.is_empty() {
            continue;
        }
        let domain = domain_of(&concept, &names);
        grouped.entry(domain).or_default().extend(concept.lines);
    }
    answer.domains = grouped
        .into_iter()
        .map(|(slug, mut lines)| {
            let is_own = |line: &OpenLine| slug.as_ref() == Some(&line.slug);
            lines.sort_by(|left, right| {
                is_own(right)
                    .cmp(&is_own(left))
                    .then_with(|| utf16_order(&left.slug, &right.slug))
                    .then(left.line.cmp(&right.line))
            });
            let domain = slug.and_then(|slug| {
                let name = names.get(&slug)?.clone();
                Some(NamedDomain { slug, name })
            });
            OpenDomain { domain, lines }
        })
        .collect();
    answer
        .domains
        .sort_by(|left, right| match (&left.domain, &right.domain) {
            (Some(one), Some(other)) => right
                .lines
                .len()
                .cmp(&left.lines.len())
                .then_with(|| utf16_order(&one.name, &other.name))
                .then_with(|| utf16_order(&one.slug, &other.slug)),
            (one, other) => one.is_none().cmp(&other.is_none()),
        });
    answer
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(slug: &str, head: &str, open: &str) -> (String, String) {
        let text = format!("---\n{head}\n---\n# T\n\n## Uncertainty\n\n{open}\n");
        (slug.to_string(), text)
    }

    fn figures(answer: &OpenLines) -> Vec<(Option<(&str, &str)>, usize)> {
        answer
            .domains
            .iter()
            .map(|group| {
                let named = group.domain.as_ref();
                (
                    named.map(|domain| (domain.slug.as_str(), domain.name.as_str())),
                    group.lines.len(),
                )
            })
            .collect()
    }

    #[test]
    fn lines_stand_under_their_domain_the_fullest_first_and_those_without_one_last() {
        let answer = open_lines_in(
            vec![
                note(
                    "domains/b",
                    "kind: domain\ntitle: Billing\ndisplay_ko: 결제",
                    "One.",
                ),
                note("domains/a", "kind: domain\ntitle: Ads (paid)", "One."),
                note("domains/calm", "kind: domain\ntitle: Calm", "- Not read."),
                note("domains/s", "kind: domain\ntitle: Stock", ""),
                note(
                    "capabilities/x",
                    "kind: capability\ntitle: X\ndomain: s",
                    "One.\n\nTwo.",
                ),
                note(
                    "elements/lost",
                    "kind: element\ndomain: domains/gone",
                    "One.\n\nTwo.\n\nThree.",
                ),
                note(
                    "capabilities/own",
                    "kind: capability\ndomain: capabilities/x",
                    "One.",
                ),
                note("wiki/page", "kind: document", "One."),
                ("README".to_string(), "## Uncertainty\n\nOne.\n".to_string()),
                (
                    "domains/broken".to_string(),
                    "---\nkind: domain\n".to_string(),
                ),
            ],
            "en",
        );
        assert_eq!(
            figures(&answer),
            vec![
                (Some(("domains/s", "Stock")), 2),
                (Some(("domains/a", "Ads")), 1),
                (Some(("domains/b", "Billing")), 1),
                (None, 4),
            ]
        );
        assert_eq!((answer.documents_read, answer.documents_unreadable), (7, 1));
    }

    #[test]
    fn a_domains_own_lines_lead_those_of_its_documents() {
        let answer = open_lines_in(
            vec![
                note("elements/z", "kind: element\ndomain: domains/b", "Z."),
                note(
                    "capabilities/a",
                    "kind: capability\ndomain: domains/b",
                    "One.\n\nTwo.",
                ),
                note("domains/b", "kind: domain", "Own."),
            ],
            "en",
        );
        let statements: Vec<&str> = answer
            .domains
            .iter()
            .flat_map(|group| &group.lines)
            .map(|line| line.statement.as_str())
            .collect();
        assert_eq!(statements, vec!["Own.", "One.", "Two.", "Z."]);
    }

    #[test]
    fn a_line_names_its_concept_in_the_readers_language_and_where_it_stands() {
        let answer = open_lines_in(
            vec![
                note(
                    "domains/b",
                    "kind: domain\ntitle: Billing\ndisplay_ko: 결제",
                    "",
                ),
                note(
                    "capabilities/refund",
                    "kind: capability\ntitle: Refund\ndisplay_ko: 환불\ndomain: domains/b",
                    "얼마나 걸리는지\n모릅니다.",
                ),
            ],
            "ko",
        );
        assert_eq!(
            serde_json::to_value(&answer).expect("json"),
            serde_json::json!({
                "domains": [{
                    "domain": { "slug": "domains/b", "name": "결제" },
                    "lines": [{
                        "slug": "capabilities/refund",
                        "concept": "환불",
                        "line": 11,
                        "statement": "얼마나 걸리는지 모릅니다.",
                        "section": "Uncertainty",
                    }],
                }],
                "documentsRead": 2,
                "documentsUnreadable": 0,
            })
        );
    }
}
