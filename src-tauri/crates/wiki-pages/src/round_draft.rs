//! What an unattended pass over the library may leave a page as: a draft that claims no approval
//! and no concept, with its links to concepts as the pass found them.

use std::collections::HashSet;

use answer_format::whitespace::{is_whitespace, trim};
use icu_normalizer::ComposingNormalizerBorrowed;
use serde::Serialize;
use vault_document::Document;
use vault_document::frontmatter::entry_parts;

const KIND: &str = "kind";
/// A page's links to concepts. Its writer adds them; a pass only carries them.
const LINK_KEYS: [&str; 2] = ["describes", "relation_notes"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum DraftFault {
    NoFrontmatter,
    /// `key` is written twice, whatever its case.
    DuplicateKey,
    /// `key` is `kind`, or a link to concepts the pass added, changed or dropped.
    ForbiddenKey,
    NotDraft,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DraftProblem {
    pub reason: DraftFault,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
}

/// What a pass asks of the text of one page.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoundText {
    /// `None` for a draft the pass may leave.
    pub problem: Option<DraftProblem>,
    /// Any reader may take a `kind:` from it, which makes it a concept.
    pub declares_kind: bool,
}

pub fn round_text(text: &str, before: Option<&str>) -> RoundText {
    RoundText {
        problem: draft_problem(text, before),
        declares_kind: declares_kind(text),
    }
}

/// Why `text` is no draft a pass may leave, against `before`, the page as the pass found it
/// (`None` for a new page). O(bytes).
fn draft_problem(text: &str, before: Option<&str>) -> Option<DraftProblem> {
    let page = Page::read(text);
    let Some(keys) = page.keys() else {
        return Some(fault(DraftFault::NoFrontmatter, None));
    };
    let mut seen = HashSet::new();
    let mut status = None;
    for (key, line) in &keys {
        if !seen.insert(key) {
            return Some(fault(DraftFault::DuplicateKey, Some(key)));
        }
        if key == KIND {
            return Some(fault(DraftFault::ForbiddenKey, Some(key)));
        }
        if key == "status" {
            status = Some(line.trim_end_matches(is_whitespace));
        }
    }
    if let Some(link) = changed_link(&keys, &page, before) {
        return Some(fault(DraftFault::ForbiddenKey, Some(link)));
    }
    let is_draft = status == Some("status: draft")
        && page.document.frontmatter().text("status") == Some("draft");
    (!is_draft).then(|| fault(DraftFault::NotDraft, None))
}

fn declares_kind(text: &str) -> bool {
    Page::read(text)
        .keys()
        .is_some_and(|keys| keys.iter().any(|(key, _)| key == KIND))
}

fn fault(reason: DraftFault, key: Option<&str>) -> DraftProblem {
    DraftProblem {
        reason,
        key: key.map(str::to_string),
    }
}

/// The link key the pass added, changed or dropped. Values are compared as read, so writing the
/// same links another way is no change; a link key spelled another way is, since no reader would
/// take it for the same key.
fn changed_link<'a>(
    keys: &'a [(String, &str)],
    page: &Page,
    before: Option<&str>,
) -> Option<&'a str> {
    let respelled = keys.iter().find(|(key, line)| {
        LINK_KEYS.contains(&&**key) && line.split(':').next() != Some(key.as_str())
    });
    if let Some((key, _)) = respelled {
        return Some(key);
    }
    let found = before.map(Page::read);
    LINK_KEYS.into_iter().find(|key| {
        let was = found
            .as_ref()
            .and_then(|page| page.document.frontmatter().get(key));
        page.document.frontmatter().get(key) != was
    })
}

struct Page {
    document: Document,
}

impl Page {
    fn read(text: &str) -> Self {
        Self {
            document: Document::from_text(&text.replace("\r\n", "\n")),
        }
    }

    /// Every key a reader may take from the frontmatter's lines, with its line: more than any one
    /// reader takes, nested and oddly spelled ones too. `None` without a closed frontmatter.
    fn keys(&self) -> Option<Vec<(String, &str)>> {
        let end = self.document.insertion_point()?;
        let opened = self.document.raw().get(..end)?;
        Some(
            opened
                .split('\n')
                .skip(1)
                .filter(|line| !is_item_or_comment(line))
                .filter_map(|line| Some((spelled_key(line)?, line)))
                .collect(),
        )
    }
}

fn is_item_or_comment(line: &str) -> bool {
    let line = line.trim_start_matches(is_whitespace);
    line.starts_with('#')
        || line
            .strip_prefix('-')
            .is_some_and(|rest| rest.is_empty() || rest.starts_with(is_whitespace))
}

fn spelled_key(line: &str) -> Option<String> {
    let is_quoted = line
        .trim_start_matches(is_whitespace)
        .starts_with(['"', '\'']);
    let quoted = is_quoted.then(|| entry_parts(line)).flatten();
    let key = match quoted {
        Some((key, _)) => key,
        None => line.split_once(':')?.0.to_string(),
    };
    let key = ComposingNormalizerBorrowed::new_nfc()
        .normalize(trim(&key))
        .to_lowercase();
    (!key.is_empty()).then_some(key)
}

#[cfg(test)]
mod tests {
    use super::*;

    const DRAFT: &str =
        "---\ntitle: Plan\nstatus: draft\nsources:\n  - sources/plan.pdf\n---\n\n## Summary\n";

    fn with_line(line: &str) -> String {
        DRAFT.replace("status: draft\n", &format!("status: draft\n{line}\n"))
    }

    fn found(text: &str, before: Option<&str>) -> Option<(DraftFault, Option<String>)> {
        draft_problem(text, before).map(|problem| (problem.reason, problem.key))
    }

    #[expect(
        clippy::unnecessary_wraps,
        reason = "its signature matches the functions it stands beside, which can fail"
    )]
    fn keyed(reason: DraftFault, key: &str) -> Option<(DraftFault, Option<String>)> {
        Some((reason, Some(key.to_string())))
    }

    #[test]
    fn only_a_page_every_reader_reads_as_a_draft_passes() {
        assert_eq!(found(DRAFT, None), None);
        assert_eq!(found(&DRAFT.replace('\n', "\r\n"), None), None);
        for other in ["status: reviewed\n", "status: \"draft\"\n", ""] {
            let text = DRAFT.replace("status: draft\n", other);
            assert_eq!(found(&text, None), Some((DraftFault::NotDraft, None)));
        }
        assert_eq!(
            found("# Plan\n", None),
            Some((DraftFault::NoFrontmatter, None))
        );
    }

    #[test]
    fn a_key_written_twice_or_a_kind_is_refused_however_it_is_spelled() {
        for line in [
            "status: reviewed",
            "  status: draft",
            "Status: reviewed",
            "'status': x",
        ] {
            assert_eq!(
                found(&with_line(line), None),
                keyed(DraftFault::DuplicateKey, "status"),
                "{line}"
            );
        }
        for line in [
            "kind: capability",
            "'kind' : capability",
            "\"Kind\": x",
            "----\nkind: x",
        ] {
            let text = with_line(line);
            assert_eq!(
                found(&text, None),
                keyed(DraftFault::ForbiddenKey, "kind"),
                "{line}"
            );
            assert!(declares_kind(&text));
        }
        assert!(!declares_kind("---\ntitle: P\n---x\n"));
        assert!(!declares_kind("---\ntitle: P\n---\nkind: text\n"));
    }

    #[test]
    fn links_to_concepts_are_carried_as_they_were_found() {
        let links = "describes:\n  - capabilities/checkout\nrelation_notes:\n  capabilities/checkout: \"Facts 1-2.\"";
        let linked = with_line(links);
        let revised = linked.replace("## Summary\n", "## Summary\n\nRevised.\n");
        assert_eq!(found(&revised, Some(&linked)), None);
        let respaced = revised.replace("  - capabilities/checkout", "- capabilities/checkout");
        assert_eq!(found(&respaced, Some(&linked)), None);
        let describes = keyed(DraftFault::ForbiddenKey, "describes");
        assert_eq!(found(&revised, None), describes);
        assert_eq!(found(&revised, Some(DRAFT)), describes);
        assert_eq!(found(DRAFT, Some(&linked)), describes);
        let capital = with_line("Describes: [capabilities/checkout]");
        assert_eq!(found(&capital, Some(&capital)), describes);
        assert_eq!(
            found(&revised.replace("Facts 1-2", "Facts 3"), Some(&linked)),
            keyed(DraftFault::ForbiddenKey, "relation_notes")
        );
    }

    /// Whatever a reader takes as a key is among the keys judged, on texts built from fence and key
    /// pieces; a list item read as a key names none the gate refuses.
    #[test]
    fn no_key_a_reader_reads_is_missed() {
        let pieces = [
            "---",
            "--- \t",
            "----",
            "---x",
            "\n",
            "\r\n",
            "\r",
            "kind: c",
            "\"kind\": c",
            "'kind' : c",
            "title: a",
            "status: draft",
            "\u{feff}",
            " ",
            "\t",
            "uid: u",
            "- x",
            "# kind: c",
            "  kind: c",
            "x",
        ];
        let mut seed = 0x9E37_79B9_7F4A_7C15u64;
        let mut next = |below: usize| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            usize::try_from(seed % below as u64).unwrap_or(0)
        };
        for _ in 0..20_000 {
            let mut text = String::from("---\n");
            for _ in 0..next(14) {
                text.push_str(pieces.get(next(pieces.len())).copied().unwrap_or_default());
            }
            if next(2) == 0 {
                text.push_str("\n---\n");
            }
            let page = Page::read(&text);
            let judged: HashSet<String> = page
                .keys()
                .unwrap_or_default()
                .into_iter()
                .map(|(key, _)| key)
                .collect();
            for key in page.document.frontmatter().keys() {
                if !is_item_or_comment(key) {
                    assert!(
                        judged.contains(&trim(key).to_lowercase()),
                        "{text:?}: {key}"
                    );
                }
            }
        }
    }
}
