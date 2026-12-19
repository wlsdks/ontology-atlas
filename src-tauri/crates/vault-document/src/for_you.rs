//! What a vault's concept documents hold for a person to decide: each document a person reserved
//! (`review_state: human_decides`), its own questions folded into it, and every other open item
//! that asks a question. The For you screen reads the rows, the rail only their count; nothing here
//! writes.
//!
//! The rows come from the Unknowns reader's walk (`recorded_unknowns`), so a file is read, skipped
//! or counted unreadable exactly as Unknowns reads it. What a run or a read settles (Needs a run,
//! Not read yet) and what a verifier settles (a recheck's drift) is not a person's and is left out.
//! Unknowns keeps counting a reserved document's questions as rows of their own; only For you folds
//! them.
//!
//! Each row carries what the map calls its concept: the name in the reader's language
//! (`display_<locale>`, else `display`, else the title before its first ` (`, else the title), and
//! the name of the domain it names. Only the documents that have a row, and their domains,
//! are read again for it, and a domain only when the walk listed it: a reference never reaches a
//! file the walk leaves out (a hidden or skipped folder, `wiki/`).

use std::collections::HashMap;

use answer_format::whitespace::trim;
use confined_files::{ConfinedPath, VaultRoot};
use serde::Serialize;

use crate::document::Document;
use crate::frontmatter::Frontmatter;
use crate::recorded_unknowns::{
    UnknownRow, concept_files, recorded_unknowns, recorded_unknowns_in, recorded_unknowns_listed,
};
use crate::uncertainty_items::UnknownState;

/// A concept document a person reserved for their decision.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct KeptRow {
    /// The document's slug, `/` separated on every system.
    pub slug: String,
    /// The agent's `review_note`; `None` when none was left.
    pub note: Option<String>,
    /// The document's open questions, in line order: shown with it, never as rows of their own.
    pub questions: Vec<KeptQuestion>,
    #[serde(flatten)]
    pub concept: ConceptLabel,
}

/// What the map calls a row's concept, each part `None` when the document does not say it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct ConceptLabel {
    /// The name in the reader's language, as the map draws it.
    pub name: Option<String>,
    /// The name of the document its `domain` names, in the reader's language.
    pub domain: Option<String>,
}

/// One open question of a reserved document.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct KeptQuestion {
    /// The 1-based line of the file the question starts on.
    pub line: usize,
    pub statement: String,
}

/// An open question of a document nobody reserved.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct QuestionRow {
    /// The document's slug, `/` separated on every system.
    pub slug: String,
    /// The 1-based line of the file the question starts on.
    pub line: usize,
    pub statement: String,
    #[serde(flatten)]
    pub concept: ConceptLabel,
}

/// The vault's rows for For you: reserved documents by slug, then questions by slug and line.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct ForYouRows {
    pub kept: Vec<KeptRow>,
    pub questions: Vec<QuestionRow>,
}

impl ForYouRows {
    /// How many rows For you lists: a reserved document is one, whatever it asks.
    pub fn count(&self) -> usize {
        self.kept.len() + self.questions.len()
    }
}

/// The For you rows of every concept document of the vault at `root`, each concept named in
/// `locale` (`en`, `ko`, ...). A file that cannot be read adds no row and never fails the call.
pub fn for_you_rows(root: &VaultRoot, locale: &str) -> ForYouRows {
    let listing = root.markdown_listing();
    let listed: HashMap<String, &ConfinedPath> = concept_files(root, &listing)
        .into_iter()
        .map(|(file, slug)| (slug, file))
        .collect();
    let rows = folded(recorded_unknowns_listed(root, &listing).rows);
    labelled(rows, locale, |slug| {
        let snapshot = listed.get(slug)?.read_snapshot().ok()??;
        Some(Document::from_bytes(snapshot.bytes).frontmatter().clone())
    })
}

/// `for_you_rows` of notes a caller holds as text, each beside its slug: the faked app of the
/// browser specs and `pnpm ui:look`, which have no folder to walk.
pub fn for_you_rows_in(notes: Vec<(String, String)>, locale: &str) -> ForYouRows {
    let texts: HashMap<String, String> = notes.iter().cloned().collect();
    labelled(folded(recorded_unknowns_in(notes).rows), locale, |slug| {
        let text = texts.get(slug)?;
        Some(Document::from_bytes(text.as_bytes()).frontmatter().clone())
    })
}

/// How many rows `for_you_rows` lists: what the rail shows, read without naming a concept.
pub fn for_you_row_count(root: &VaultRoot) -> usize {
    folded(recorded_unknowns(root).rows).count()
}

/// `rows` with each concept's label, `read` giving a document's frontmatter by its slug; each
/// document is read once however many rows name it.
fn labelled(
    mut rows: ForYouRows,
    locale: &str,
    read: impl Fn(&str) -> Option<Frontmatter>,
) -> ForYouRows {
    let mut held: HashMap<String, Option<Frontmatter>> = HashMap::new();
    let mut label = |slug: &str| -> ConceptLabel {
        let mut frontmatter_of = |slug: &str| -> Option<Frontmatter> {
            held.entry(slug.to_string())
                .or_insert_with(|| read(slug))
                .clone()
        };
        let Some(frontmatter) = frontmatter_of(slug) else {
            return ConceptLabel::default();
        };
        let domain = stated(&frontmatter, "domain").and_then(|reference| {
            // A slug, or a bare name under `domains/`.
            let named = frontmatter_of(reference).or_else(|| {
                (!reference.contains('/'))
                    .then(|| frontmatter_of(&format!("domains/{reference}")))
                    .flatten()
            });
            named.and_then(|domain| name_in(&domain, locale))
        });
        ConceptLabel {
            name: name_in(&frontmatter, locale),
            domain,
        }
    };
    for kept in &mut rows.kept {
        kept.concept = label(&kept.slug);
    }
    for question in &mut rows.questions {
        question.concept = label(&question.slug);
    }
    rows
}

/// The trimmed text under `key`, when it holds some.
fn stated<'a>(frontmatter: &'a Frontmatter, key: &str) -> Option<&'a str> {
    frontmatter
        .text(key)
        .map(trim)
        .filter(|text| !text.is_empty())
}

/// What the map calls a concept in `locale`: never a name whose bytes were read in the wrong
/// encoding (UTF-8 read as Latin-1 leaves C1 controls, a decoder leaves U+FFFD).
fn name_in(frontmatter: &Frontmatter, locale: &str) -> Option<String> {
    let is_broken = |character| matches!(character, '\u{80}'..='\u{9f}' | '\u{fffd}');
    let localized = (locale.len() == 2 && locale.bytes().all(|byte| byte.is_ascii_lowercase()))
        .then(|| stated(frontmatter, &format!("display_{locale}")))
        .flatten()
        .filter(|name| !name.contains(is_broken));
    let title = stated(frontmatter, "title");
    let short_title = title.map(|title| match title.find(" (") {
        Some(at) if at > 0 => trim(title.get(..at).unwrap_or(title)),
        _ => title,
    });
    localized
        .or_else(|| stated(frontmatter, "display"))
        .or(short_title)
        .map(str::to_string)
}

/// `rows` in the reader's order (by slug, then line, a reservation first) as For you lists them.
fn folded(rows: Vec<UnknownRow>) -> ForYouRows {
    let mut answer = ForYouRows::default();
    for row in rows {
        match row.state {
            UnknownState::Raised => answer.kept.push(KeptRow {
                note: (!row.statement.is_empty()).then_some(row.statement),
                slug: row.slug,
                questions: Vec::new(),
                concept: ConceptLabel::default(),
            }),
            UnknownState::Question => {
                // A reservation sorts before its document's lines, so the last kept row is the
                // only one this question can belong to.
                let line = row.line.unwrap_or_default();
                match answer.kept.last_mut() {
                    Some(kept) if kept.slug == row.slug => kept.questions.push(KeptQuestion {
                        line,
                        statement: row.statement,
                    }),
                    _ => answer.questions.push(QuestionRow {
                        slug: row.slug,
                        line,
                        statement: row.statement,
                        concept: ConceptLabel::default(),
                    }),
                }
            }
            UnknownState::Unread | UnknownState::NeedsRun => {}
        }
    }
    answer
}

#[cfg(test)]
#[expect(
    clippy::disallowed_methods,
    reason = "the test plants a temporary vault and reads every byte of it back to see nothing was written"
)]
mod tests {
    use std::collections::BTreeMap;
    use std::path::{Path, PathBuf};

    use super::*;

    /// Every file under `folder` with its bytes, to tell that a read wrote nothing.
    fn every_file(folder: &Path) -> BTreeMap<PathBuf, Vec<u8>> {
        let mut files = BTreeMap::new();
        let mut pending = vec![folder.to_path_buf()];
        while let Some(current) = pending.pop() {
            for entry in std::fs::read_dir(&current).expect("list") {
                let path = entry.expect("entry").path();
                if path.is_dir() {
                    pending.push(path);
                } else {
                    files.insert(path.clone(), std::fs::read(&path).expect("read"));
                }
            }
        }
        files
    }

    fn write(folder: &Path, relative: &str, text: &str) {
        let path = folder.join(relative);
        std::fs::create_dir_all(path.parent().expect("parent")).expect("folders");
        std::fs::write(path, text).expect("write");
    }

    #[test]
    fn only_a_question_and_a_reserved_document_reach_a_person_and_the_folder_is_untouched() {
        let folder = tempfile::tempdir().expect("folder");
        let vault = folder.path();
        // A confirmed capability citing code changed after it: Recheck's, a verifier settles it.
        write(
            vault,
            "capabilities/cart.md",
            "---\nkind: capability\ntitle: Cart\nreview_state: confirmed\n---\n# Cart\n\nReads `src/cart.ts`.\n",
        );
        write(vault, "src/cart.ts", "export const cart = 2;\n");
        write(
            vault,
            "capabilities/import.md",
            "---\nkind: capability\ntitle: Import (CSV)\ndomain: billing\n---\n## Uncertainty\n\n- [ ] Run the import once.\n- The retry path is not read yet.\n- Should imports stop on the first bad row?\n",
        );
        write(
            vault,
            "domains/billing.md",
            "---\nkind: domain\ntitle: Billing\ndisplay_ko: 결제\nreview_state: human_decides\nreview_note: Refund rules are a policy call.\n---\n## Uncertainty\n\n- Who approves a refund above the limit?\n- [ ] Run the refund job.\n- Does a partial refund reopen the order?\n",
        );
        let before = every_file(vault);

        let root = VaultRoot::open(vault).expect("vault");
        let rows = for_you_rows(&root, "en");

        assert_eq!(
            rows,
            ForYouRows {
                kept: vec![KeptRow {
                    slug: "domains/billing".to_string(),
                    note: Some("Refund rules are a policy call.".to_string()),
                    questions: vec![
                        KeptQuestion {
                            line: 10,
                            statement: "Who approves a refund above the limit?".to_string(),
                        },
                        KeptQuestion {
                            line: 12,
                            statement: "Does a partial refund reopen the order?".to_string(),
                        },
                    ],
                    concept: ConceptLabel {
                        name: Some("Billing".to_string()),
                        domain: None,
                    },
                }],
                questions: vec![QuestionRow {
                    slug: "capabilities/import".to_string(),
                    line: 10,
                    statement: "Should imports stop on the first bad row?".to_string(),
                    concept: ConceptLabel {
                        name: Some("Import".to_string()),
                        domain: Some("Billing".to_string()),
                    },
                }],
            }
        );
        let in_korean = for_you_rows(&root, "ko");
        assert_eq!(in_korean.kept[0].concept.name.as_deref(), Some("결제"));
        assert_eq!(
            in_korean.questions[0].concept.domain.as_deref(),
            Some("결제")
        );
        assert_eq!(for_you_row_count(&root), 2);
        assert_eq!(every_file(vault), before);
    }

    #[test]
    fn a_domain_reference_never_reads_a_file_the_walk_leaves_out() {
        let folder = tempfile::tempdir().expect("folder");
        let vault = folder.path();
        let asking = |domain: &str| {
            format!(
                "---\nkind: capability\ntitle: Ask\ndomain: {domain}\n---\n## Uncertainty\n\n- Keep it?\n"
            )
        };
        write(vault, "capabilities/hidden.md", &asking(".private/notes"));
        write(
            vault,
            "capabilities/skipped.md",
            &asking("node_modules/notes"),
        );
        write(vault, "capabilities/wiki.md", &asking("wiki/notes"));
        write(vault, "capabilities/listed.md", &asking("domains/billing"));
        for hidden in [
            ".private/notes.md",
            "node_modules/notes.md",
            "wiki/notes.md",
        ] {
            write(vault, hidden, "---\nkind: domain\ntitle: Secret\n---\n");
        }
        write(
            vault,
            "domains/billing.md",
            "---\nkind: domain\ntitle: Billing\n---\n",
        );

        let root = VaultRoot::open(vault).expect("vault");
        let domains: Vec<(String, Option<String>)> = for_you_rows(&root, "en")
            .questions
            .into_iter()
            .map(|row| (row.slug, row.concept.domain))
            .collect();

        assert_eq!(
            domains,
            vec![
                ("capabilities/hidden".to_string(), None),
                (
                    "capabilities/listed".to_string(),
                    Some("Billing".to_string())
                ),
                ("capabilities/skipped".to_string(), None),
                ("capabilities/wiki".to_string(), None),
            ]
        );
    }

    #[test]
    fn held_texts_name_their_concepts_as_a_folder_does() {
        let notes = vec![
            (
                "capabilities/refund".to_string(),
                "---\nkind: capability\ntitle: Refund\ndisplay_ja: 返金\ndomain: domains/billing\n---\n## Uncertainty\n\n- Who approves?\n".to_string(),
            ),
            (
                "domains/billing".to_string(),
                "---\nkind: domain\ntitle: Billing (payments)\n---\n".to_string(),
            ),
        ];
        let rows = for_you_rows_in(notes, "ja");
        assert_eq!(
            rows.questions[0].concept,
            ConceptLabel {
                name: Some("返金".to_string()),
                domain: Some("Billing".to_string()),
            }
        );
    }

    #[test]
    fn a_reservation_without_a_note_or_questions_is_still_one_row() {
        let rows = folded(vec![
            UnknownRow {
                slug: "elements/cache".to_string(),
                line: None,
                statement: String::new(),
                state: UnknownState::Raised,
                paths: Vec::new(),
            },
            UnknownRow {
                slug: "elements/queue".to_string(),
                line: Some(4),
                statement: "Keep it?".to_string(),
                state: UnknownState::Question,
                paths: Vec::new(),
            },
        ]);
        assert_eq!(rows.count(), 2);
        assert_eq!(rows.kept[0].note, None);
        assert!(rows.kept[0].questions.is_empty());
        assert_eq!(rows.questions[0].slug, "elements/queue");
    }

    #[test]
    fn the_answer_serializes_in_the_shape_the_screen_reads() {
        let rows = ForYouRows {
            kept: vec![KeptRow {
                slug: "domains/billing".to_string(),
                note: None,
                questions: vec![KeptQuestion {
                    line: 9,
                    statement: "Who approves?".to_string(),
                }],
                concept: ConceptLabel {
                    name: Some("Billing".to_string()),
                    domain: None,
                },
            }],
            questions: vec![QuestionRow {
                slug: "capabilities/import".to_string(),
                line: 7,
                statement: "Stop?".to_string(),
                concept: ConceptLabel::default(),
            }],
        };
        assert_eq!(
            serde_json::to_value(&rows).expect("json"),
            serde_json::json!({
                "kept": [{
                    "slug": "domains/billing",
                    "note": null,
                    "questions": [{ "line": 9, "statement": "Who approves?" }],
                    "name": "Billing",
                    "domain": null,
                }],
                "questions": [{
                    "slug": "capabilities/import",
                    "line": 7,
                    "statement": "Stop?",
                    "name": null,
                    "domain": null,
                }],
            })
        );
    }
}
