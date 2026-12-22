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
//!
//! Beside the rows, once for each document that has one, stands what that document says
//! (`row_document`), from the same second read: the person answers with it in view. A document whose
//! last question was just answered has no row and stands there too when the caller names it, so the
//! screen shows what the answer made of it. The count does none of this.

use std::collections::HashMap;

use answer_format::whitespace::trim;
use confined_files::{ConfinedPath, VaultRoot, utf16_order};
use serde::Serialize;

use crate::document::{Document, RawShape};
use crate::frontmatter::Frontmatter;
use crate::recorded_unknowns::{
    UnknownRow, concept_files, recorded_unknowns, recorded_unknowns_in, recorded_unknowns_listed,
};
use crate::row_document::{RowDocument, UnverifiedLine};
use crate::uncertainty_items::UnknownState;

/// How many answered documents one read describes beyond those with a row; the rest are left out.
pub const ANSWERED_DOCUMENTS_MAX: usize = 64;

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

/// The vault's rows for For you: reserved documents by slug, then questions by slug and line; and
/// what each document with a row, or named as answered, says, once, by slug.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct ForYouRows {
    pub kept: Vec<KeptRow>,
    pub questions: Vec<QuestionRow>,
    pub documents: Vec<RowDocument>,
}

impl ForYouRows {
    /// How many rows For you lists: a reserved document is one, whatever it asks.
    pub fn count(&self) -> usize {
        self.kept.len() + self.questions.len()
    }
}

/// The For you rows of every concept document of the vault at `root`, each concept named in
/// `locale` (`en`, `ko`, ...). A file that cannot be read adds nothing and never fails the call.
///
/// `answered` names documents to describe whether or not they still have a row, at most
/// `ANSWERED_DOCUMENTS_MAX`. A name is only looked up among the files the walk listed, never made
/// into a path, and one that is no listed concept adds nothing; no row and no count depends on it.
pub fn for_you_rows(root: &VaultRoot, locale: &str, answered: &[String]) -> ForYouRows {
    let listing = root.markdown_listing();
    let listed: HashMap<String, &ConfinedPath> = concept_files(root, &listing)
        .into_iter()
        .map(|(file, slug)| (slug, file))
        .collect();
    let rows = recorded_unknowns_listed(root, &listing).rows;
    described(rows, locale, answered, |slug| {
        let snapshot = listed.get(slug)?.read_snapshot().ok()??;
        Some(Document::from_bytes(snapshot.bytes))
    })
}

/// `for_you_rows` of notes a caller holds as text, each beside its slug: the faked app of the
/// browser specs and `pnpm ui:look`, which have no folder to walk.
pub fn for_you_rows_in(
    notes: Vec<(String, String)>,
    locale: &str,
    answered: &[String],
) -> ForYouRows {
    let texts: HashMap<String, String> = notes.iter().cloned().collect();
    described(recorded_unknowns_in(notes).rows, locale, answered, |slug| {
        texts.get(slug).map(|text| Document::from_text(text))
    })
}

/// How many rows `for_you_rows` lists: what the rail shows, read without naming or describing a
/// concept.
pub fn for_you_row_count(root: &VaultRoot) -> usize {
    folded(recorded_unknowns(root).rows).count()
}

/// Each document `read` gives by its slug, read once however many rows name it.
struct HeldDocuments<Read> {
    read: Read,
    held: HashMap<String, Option<Document>>,
}

impl<Read: Fn(&str) -> Option<Document>> HeldDocuments<Read> {
    fn get(&mut self, slug: &str) -> Option<&Document> {
        self.held
            .entry(slug.to_string())
            .or_insert_with(|| (self.read)(slug))
            .as_ref()
    }

    /// The name of the document a `domain` reference names: a slug, or a bare name under
    /// `domains/`.
    fn domain_name(&mut self, reference: &str, locale: &str) -> Option<String> {
        if let Some(domain) = self.get(reference) {
            return name_in(domain.frontmatter(), locale);
        }
        if reference.contains('/') {
            return None;
        }
        self.get(&format!("domains/{reference}"))
            .and_then(|domain| name_in(domain.frontmatter(), locale))
    }

    fn label(&mut self, slug: &str, locale: &str) -> ConceptLabel {
        let Some(document) = self.get(slug) else {
            return ConceptLabel::default();
        };
        let name = name_in(document.frontmatter(), locale);
        let reference = stated(document.frontmatter(), "domain").map(str::to_string);
        ConceptLabel {
            name,
            domain: reference.and_then(|reference| self.domain_name(&reference, locale)),
        }
    }
}

/// `rows`, in the reader's order, folded for a person, with each concept's label and what each
/// document with a row or named in `answered` says.
fn described(
    rows: Vec<UnknownRow>,
    locale: &str,
    answered: &[String],
    read: impl Fn(&str) -> Option<Document>,
) -> ForYouRows {
    let mut documents = HeldDocuments {
        read,
        held: HashMap::new(),
    };
    let (set_aside, for_a_person): (Vec<_>, Vec<_>) = rows
        .into_iter()
        .partition(|row| matches!(row.state, UnknownState::Unread | UnknownState::NeedsRun));
    let mut answer = folded(for_a_person);
    for kept in &mut answer.kept {
        kept.concept = documents.label(&kept.slug, locale);
    }
    for question in &mut answer.questions {
        question.concept = documents.label(&question.slug, locale);
    }

    let mut unverified: HashMap<String, Vec<UnverifiedLine>> = HashMap::new();
    for row in set_aside {
        unverified
            .entry(row.slug)
            .or_default()
            .push(UnverifiedLine {
                line: row.line.unwrap_or_default(),
                statement: row.statement,
            });
    }
    let mut slugs: Vec<&str> = answer
        .kept
        .iter()
        .map(|kept| kept.slug.as_str())
        .chain(
            answer
                .questions
                .iter()
                .map(|question| question.slug.as_str()),
        )
        .collect();
    slugs.extend(
        answered
            .iter()
            .take(ANSWERED_DOCUMENTS_MAX)
            .map(String::as_str)
            .filter(|slug| documents.get(slug).is_some_and(is_concept)),
    );
    slugs.sort_by(|left, right| utf16_order(left, right));
    slugs.dedup();
    answer.documents = slugs
        .into_iter()
        .filter_map(|slug| {
            let lines = unverified.remove(slug).unwrap_or_default();
            Some(RowDocument::of(slug, documents.get(slug)?, lines))
        })
        .collect();
    answer
}

/// Whether the walk's reader takes `document` as a concept, as every row's document is.
fn is_concept(document: &Document) -> bool {
    document.shape() != RawShape::Unclosed
        && document
            .frontmatter()
            .text("kind")
            .is_some_and(|kind| !kind.is_empty())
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
            "---\nkind: capability\ntitle: Import (CSV)\ndomain: billing\npath: src/import.ts\n---\nReads orders.\n\n## Includes\n- CSV files,\n  one order a row.\n\n## Excludes\n- Refunds.\n\n## Uncertainty\n- [ ] Run the import once.\n- The retry path is not read yet.\n- Should imports stop on the first bad row?\n",
        );
        write(
            vault,
            "domains/billing.md",
            "---\nkind: domain\ntitle: Billing\ndisplay_ko: 결제\nreview_state: human_decides\nreview_note: Refund rules are a policy call.\n---\n## Uncertainty\n\n- Who approves a refund above the limit?\n- [ ] Run the refund job.\n- Does a partial refund reopen the order?\n",
        );
        let before = every_file(vault);

        let root = VaultRoot::open(vault).expect("vault");
        let rows = for_you_rows(&root, "en", &[]);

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
                    line: 19,
                    statement: "Should imports stop on the first bad row?".to_string(),
                    concept: ConceptLabel {
                        name: Some("Import".to_string()),
                        domain: Some("Billing".to_string()),
                    },
                }],
                documents: vec![
                    RowDocument {
                        slug: "capabilities/import".to_string(),
                        definition: Some("Reads orders.".to_string()),
                        excludes: vec!["Refunds.".to_string()],
                        includes: vec!["CSV files, one order a row.".to_string()],
                        unverified: vec![
                            UnverifiedLine {
                                line: 17,
                                statement: "Run the import once.".to_string(),
                            },
                            UnverifiedLine {
                                line: 18,
                                statement: "The retry path is not read yet.".to_string(),
                            },
                        ],
                        path: Some("src/import.ts".to_string()),
                        reading_chars: 13 + 8 + 27 + 20 + 31,
                    },
                    RowDocument {
                        slug: "domains/billing".to_string(),
                        unverified: vec![UnverifiedLine {
                            line: 11,
                            statement: "Run the refund job.".to_string(),
                        }],
                        reading_chars: 19,
                        ..RowDocument::default()
                    },
                ],
            }
        );
        let in_korean = for_you_rows(&root, "ko", &[]);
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
        let domains: Vec<(String, Option<String>)> = for_you_rows(&root, "en", &[])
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
    fn an_answered_document_comes_back_with_its_new_text_and_adds_no_row() {
        let folder = tempfile::tempdir().expect("folder");
        let vault = folder.path().join("vault");
        let concept = |lead: &str, open: &str| {
            format!("---\nkind: domain\n---\n{lead}\n\n## Uncertainty\n{open}\n")
        };
        write(
            &vault,
            "domains/shop.md",
            &concept("Sells.", "- Who approves?"),
        );
        write(&vault, "domains/bank.md", &concept("Pays.", "- Who pays?"));
        write(&vault, "README.md", "# Readme\n");
        for left_out in [".hidden.md", "wiki/page.md", "../outside.md"] {
            write(&vault, left_out, &concept("Secret.", "- Not read."));
        }
        let root = VaultRoot::open(&vault).expect("vault");
        let named = |slugs: &[&str]| {
            slugs
                .iter()
                .map(|slug| (*slug).to_string())
                .collect::<Vec<_>>()
        };
        let slugs = |rows: &ForYouRows| -> Vec<String> {
            rows.documents
                .iter()
                .map(|document| document.slug.clone())
                .collect()
        };
        assert_eq!(for_you_row_count(&root), 2);

        write(
            &vault,
            "domains/shop.md",
            &concept("Sells. The owner approves.", "- [ ] Run it."),
        );
        let without = for_you_rows(&root, "en", &[]);
        assert_eq!(slugs(&without), vec!["domains/bank"]);
        let asked = named(&[
            "domains/shop",
            "domains/shop",
            "domains/bank",
            "domains/gone",
            "domains/../domains/shop",
            "../outside",
            ".hidden",
            "wiki/page",
            "README",
        ]);
        let with = for_you_rows(&root, "en", &asked);
        assert_eq!(
            (&with.kept, &with.questions),
            (&without.kept, &without.questions)
        );
        assert_eq!(for_you_row_count(&root), 1);
        assert_eq!(slugs(&with), vec!["domains/bank", "domains/shop"]);
        let shop = with.documents.last().expect("the answered document");
        assert_eq!(
            shop.definition.as_deref(),
            Some("Sells. The owner approves.")
        );
        assert_eq!(
            shop.unverified,
            vec![UnverifiedLine {
                line: 7,
                statement: "Run it.".to_string(),
            }]
        );

        let mut past_the_limit = vec!["domains/gone".to_string(); ANSWERED_DOCUMENTS_MAX];
        past_the_limit.push("domains/shop".to_string());
        assert_eq!(for_you_rows(&root, "en", &past_the_limit), without);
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
        let rows = for_you_rows_in(notes, "ja", &[]);
        assert_eq!(
            rows.questions[0].concept,
            ConceptLabel {
                name: Some("返金".to_string()),
                domain: Some("Billing".to_string()),
            }
        );
    }

    #[test]
    fn a_document_stands_once_however_many_questions_it_asks_and_one_without_a_row_not_at_all() {
        let note = |slug: &str, body: &str| {
            (
                slug.to_string(),
                format!("---\nkind: element\n---\n## Uncertainty\n{body}"),
            )
        };
        let notes = vec![
            note("elements/queue", "- Keep it?\n- Not read.\n- Rename it?\n"),
            note("elements/quiet", "- Not read either.\n"),
        ];
        let rows = for_you_rows_in(notes, "en", &[]);
        assert_eq!(rows.questions.len(), 2);
        assert_eq!(
            rows.documents,
            vec![RowDocument {
                slug: "elements/queue".to_string(),
                unverified: vec![UnverifiedLine {
                    line: 6,
                    statement: "Not read.".to_string(),
                }],
                reading_chars: 9,
                ..RowDocument::default()
            }]
        );
    }

    #[test]
    fn a_document_gone_before_the_second_read_keeps_its_row_and_adds_no_entry() {
        let text = "---\nkind: element\n---\n## Uncertainty\n- Keep it?\n";
        let recorded = recorded_unknowns_in(vec![("elements/queue".to_string(), text.to_string())]);
        let rows = described(recorded.rows, "en", &["elements/queue".to_string()], |_| {
            None
        });
        assert_eq!(rows.count(), 1);
        assert!(rows.documents.is_empty());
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
            documents: vec![RowDocument {
                slug: "capabilities/import".to_string(),
                unverified: vec![UnverifiedLine {
                    line: 8,
                    statement: "Run it.".to_string(),
                }],
                reading_chars: 7,
                ..RowDocument::default()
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
                "documents": [{
                    "slug": "capabilities/import",
                    "definition": null,
                    "excludes": [],
                    "includes": [],
                    "unverified": [{ "line": 8, "statement": "Run it." }],
                    "path": null,
                    "readingChars": 7,
                }],
            })
        );
    }
}
