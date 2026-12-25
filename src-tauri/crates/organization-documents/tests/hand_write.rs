//! A document, a relation, a measure's value and the end of a promise made by hand, against a copy of a committed fixture
//! folder: what each rule writes, what the folder then reads, every refusal, and Undo.

#![expect(
    clippy::disallowed_methods,
    clippy::unwrap_used,
    reason = "the helpers plant, apply and read the files of a temporary copy of the fixture folder"
)]

#[path = "support/day.rs"]
mod day;

use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::LazyLock;

use confined_files::VaultRoot;
use day::day;
use organization_documents::{
    AnswerKind, ClosingRequest, Day, DocumentType, FileNow, FileWrite, FolderRead, HandReceipt,
    HandRefusal, HandWrite, MeasureVerdictKind, MeasureWord, OrganizationDocument, READ_LOG_PATH,
    RELATIONS, ReadingRequest, RelationRequest, SourceText, TargetBound, TargetRequest,
    close_promise, judge_folder, new_document, new_reading, new_relation, new_target,
    organization_measures, organization_today, overview, read_folder, read_log_sources, relation,
    relation_choices, undo_hand_write,
};

const TODAY: &str = "2026-12-05";
/// The day a request below is made on, built once so a request can hold it for good.
static REQUEST_DAY: LazyLock<Day> = LazyLock::new(|| day(TODAY));
const VENDOR: &str = "organization/decisions/vendor-choice";
const LEAD: &str = "organization/roles/claims-team-lead";
const GOAL: &str = "organization/goals/faster-refunds";
const FINANCE_LEAD: &str = "organization/roles/finance-lead";
const SENTENCE: &str = "The finance lead picks the payment vendor, she said.";

/// A copy of the fixture folder in a temporary directory, removed when dropped.
struct Folder {
    _directory: tempfile::TempDir,
    root: PathBuf,
}

impl Folder {
    fn copy() -> Self {
        Self::copy_of("folder")
    }

    /// A copy of the fixture folder `tests/fixtures/<name>`.
    fn copy_of(name: &str) -> Self {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().join("vault");
        copy(
            &Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("tests/fixtures")
                .join(name),
            &root,
        );
        Self {
            _directory: directory,
            root,
        }
    }

    fn read(&self) -> FolderRead {
        read_folder(&VaultRoot::open(&self.root).unwrap())
    }

    fn text(&self, path: &str) -> Option<String> {
        std::fs::read_to_string(self.root.join(path)).ok()
    }

    fn taken(&self) -> impl Fn(&str) -> bool + '_ {
        move |path: &str| self.root.join(path).exists()
    }

    /// Writes every file of `write` as it says.
    fn apply(&self, write: &HandWrite) {
        for FileWrite { path, after, .. } in &write.files {
            let file = self.root.join(path);
            match after {
                Some(text) => {
                    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
                    std::fs::write(file, text).unwrap();
                }
                None => std::fs::remove_file(file).unwrap(),
            }
        }
    }

    fn undo(&self, receipt: &HandReceipt) -> Result<HandWrite, HandRefusal> {
        let texts: HashMap<String, String> = receipt
            .created
            .iter()
            .map(|file| &file.path)
            .chain(receipt.changed.iter().map(|file| &file.path))
            .filter_map(|path| Some((path.clone(), self.text(path)?)))
            .collect();
        undo_hand_write(receipt, &self.read(), |path| match texts.get(path) {
            Some(text) => FileNow::Text(text),
            None => FileNow::Absent,
        })
    }
}

fn copy(from: &Path, to: &Path) {
    std::fs::create_dir_all(to).unwrap();
    for entry in std::fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        let target = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy(&entry.path(), &target);
        } else {
            std::fs::copy(entry.path(), target).unwrap();
        }
    }
}

fn said(from: &'static str, says: &'static str, to: &'static str) -> RelationRequest<'static> {
    RelationRequest {
        from,
        says,
        to,
        basis: "said",
        by: Some(LEAD),
        when: "2026-12-04",
        sentence: SENTENCE,
        today: &REQUEST_DAY,
    }
}

fn codes_of(folder: &FolderRead, slug: &str) -> Vec<String> {
    folder
        .document(slug)
        .unwrap()
        .judgement
        .problems
        .iter()
        .map(|problem| problem.code.clone())
        .collect()
}

#[test]
fn a_new_document_passes_the_shape_named_by_its_title_or_by_the_date_when_it_has_no_word() {
    let folder = Folder::copy();
    let read = folder.read();
    let made = new_document(
        &read,
        "role",
        "Payments Officer",
        &day(TODAY),
        folder.taken(),
    )
    .unwrap();
    assert_eq!(made.slug, "organization/roles/payments-officer");
    folder.apply(&made.write);
    let korean = "\u{ACB0}\u{C81C} \u{B2F4}\u{B2F9}";
    let named = new_document(&folder.read(), "role", korean, &day(TODAY), folder.taken()).unwrap();
    assert_eq!(
        named.slug,
        "organization/roles/\u{ACB0}\u{C81C}-\u{B2F4}\u{B2F9}"
    );
    folder.apply(&named.write);
    let dated = new_document(&folder.read(), "role", "?!", &day(TODAY), folder.taken()).unwrap();
    assert_eq!(dated.slug, "organization/roles/role-2026-12-05");
    folder.apply(&dated.write);
    let again = new_document(&folder.read(), "role", "...", &day(TODAY), folder.taken());
    assert_eq!(again.unwrap().slug, "organization/roles/role-2026-12-05-2");

    let after = folder.read();
    for slug in [made.slug.as_str(), named.slug.as_str(), dated.slug.as_str()] {
        assert_eq!(codes_of(&after, slug), Vec::<String>::new(), "{slug}");
        assert_eq!(
            after.document(slug).unwrap().judgement.kind,
            Some(DocumentType::Role)
        );
    }
    assert_eq!(after.title_of(&named.slug), korean);
    assert_eq!(made.write.receipt().created.len(), 1);

    // A relation from and to a document named in Hangul lands and reads back as a link.
    for (from, to) in [
        (named.slug.as_str(), LEAD),
        (made.slug.as_str(), named.slug.as_str()),
    ] {
        let request = RelationRequest {
            from,
            says: "reports_to",
            to,
            basis: "said",
            by: Some(named.slug.as_str()),
            when: "2026-12-04",
            sentence: SENTENCE,
            today: &day(TODAY),
        };
        let drawn = new_relation(
            &folder.read(),
            folder.text(READ_LOG_PATH).as_deref(),
            &request,
            folder.taken(),
        )
        .unwrap();
        folder.apply(&drawn.write);
        let read = folder.read();
        assert_eq!(codes_of(&read, from), Vec::<String>::new(), "{from}");
        let claims = &read.document(from).unwrap().judgement.claims;
        let link = claims.last().unwrap();
        assert_eq!((link.answer.as_str(), link.is_link), (to, true), "{from}");
        assert_eq!(link.by.as_deref(), Some(named.slug.as_str()), "{from}");
    }
}

#[test]
fn a_title_a_document_of_the_same_type_carries_is_refused_with_its_slug() {
    let folder = Folder::copy();
    let read = folder.read();
    let refused = new_document(
        &read,
        "role",
        "  claims TEAM\u{200B} lead ",
        &day(TODAY),
        folder.taken(),
    );
    assert_eq!(refused, Err(HandRefusal::TitleTaken(LEAD.into())));
    let as_a_unit = new_document(
        &read,
        "unit",
        "Claims team lead",
        &day(TODAY),
        folder.taken(),
    );
    assert_eq!(
        as_a_unit.unwrap().slug,
        "organization/units/claims-team-lead"
    );
    for (title, code) in [
        ("", "title"),
        (" \u{200B} ", "title"),
        (&*"x".repeat(121), "title"),
    ] {
        let refused = new_document(&read, "role", title, &day(TODAY), folder.taken()).unwrap_err();
        assert_eq!(refused.code(), code, "{title:?}");
    }
    assert!(new_document(&read, "role", &"x".repeat(120), &day(TODAY), folder.taken()).is_ok());
    let refused = new_document(&read, "person", "Dana", &day(TODAY), folder.taken()).unwrap_err();
    assert_eq!(refused.code(), "type");
}

#[test]
fn the_choices_for_two_types_are_the_link_rows_of_the_table_and_a_pair_without_one_has_none() {
    assert_eq!(
        relation_choices(DocumentType::Decision, DocumentType::Role),
        ["decided_by"]
    );
    assert_eq!(
        relation_choices(DocumentType::Goal, DocumentType::Role),
        ["wanted_by", "opposed_by"]
    );
    assert_eq!(
        relation_choices(DocumentType::Unit, DocumentType::Role),
        Vec::<&str>::new()
    );
    assert_eq!(
        relation_choices(DocumentType::Role, DocumentType::Commitment),
        Vec::<&str>::new()
    );
    let mut offered = 0;
    for subject in DocumentType::ALL {
        for object in DocumentType::ALL {
            for says in relation_choices(subject, object) {
                let (_, row) = relation(subject, says).unwrap();
                assert!(
                    matches!(row.answer, AnswerKind::Link(targets) if targets.contains(&object)),
                    "{subject:?} {says} {object:?}"
                );
                offered += 1;
            }
        }
    }
    let links: usize = RELATIONS
        .iter()
        .map(|row| match row.answer {
            AnswerKind::Link(targets) => targets.len(),
            AnswerKind::Literal => 0,
        })
        .sum();
    assert_eq!(offered, links);
}

#[test]
fn no_pair_of_types_is_offered_a_measure_word_and_one_named_by_hand_is_refused() {
    let measure_words: Vec<&str> = MeasureWord::ALL.iter().map(|word| word.name()).collect();
    for subject in DocumentType::ALL {
        for object in DocumentType::ALL {
            let choices = relation_choices(subject, object);
            assert!(
                choices.iter().all(|says| !measure_words.contains(says)),
                "{subject:?} {object:?} {choices:?}"
            );
        }
    }
    // The neighbour: a goal is offered relations onto a role, just none of the measure words.
    assert!(!relation_choices(DocumentType::Goal, DocumentType::Role).is_empty());
    let folder = Folder::copy();
    let read = folder.read();
    for says in measure_words {
        let request = said(GOAL, says, LEAD);
        let refused = new_relation(
            &read,
            folder.text(READ_LOG_PATH).as_deref(),
            &request,
            folder.taken(),
        )
        .unwrap_err();
        assert_eq!(refused.code(), "relation", "{says}");
    }
}

#[test]
fn a_relation_onto_a_goal_that_already_holds_a_bad_reading_lands() {
    let folder = Folder::copy();
    let path = folder.root.join(format!("{GOAL}.md"));
    let goal = std::fs::read_to_string(&path).unwrap();
    let bad_reading = "  - says: reading\n    name: days to pay\n    value: \"about 14\"\n    basis: said\n    by: organization/roles/claims-team-lead\n    when: 2026-11-12\n    source: sources/2026-11-12-finance-meeting.md\n    quote: \"Claims lead: My team wants refunds paid faster.\"\n";
    std::fs::write(
        &path,
        goal.replacen(
            "---\n\n## Summary",
            &format!("{bad_reading}---\n\n## Summary"),
            1,
        ),
    )
    .unwrap();
    let read = folder.read();
    assert!(codes_of(&read, GOAL).contains(&"measure-value-not-a-number".to_string()));
    let request = said(GOAL, "wanted_by", FINANCE_LEAD);
    let made = new_relation(
        &read,
        folder.text(READ_LOG_PATH).as_deref(),
        &request,
        folder.taken(),
    );
    assert!(made.is_ok(), "{:?}", made.err());
}

#[test]
fn a_relation_passes_the_judge_its_quote_is_in_its_note_and_the_note_is_read() {
    let folder = Folder::copy();
    let before = folder.read();
    let lead_before = folder.text(&format!("{LEAD}.md")).unwrap();
    let request = RelationRequest {
        from: LEAD,
        says: "reports_to",
        to: FINANCE_LEAD,
        basis: "seen",
        by: None,
        ..said(LEAD, "reports_to", FINANCE_LEAD)
    };
    let made = new_relation(
        &before,
        folder.text(READ_LOG_PATH).as_deref(),
        &request,
        folder.taken(),
    )
    .unwrap();
    assert_eq!(made.note, "sources/notes/2026-12-04-1.md");
    folder.apply(&made.write);
    assert_eq!(
        folder.text(&made.note).unwrap(),
        format!("2026-12-04\n\n{SENTENCE}\n")
    );

    let receipt = made.write.receipt();
    let document = receipt
        .changed
        .iter()
        .find(|file| file.path == format!("{LEAD}.md"))
        .unwrap();
    assert_eq!(document.replaced, "");
    let lead_after = folder.text(&format!("{LEAD}.md")).unwrap();
    let mut without = lead_after;
    without.replace_range(document.at..document.at + document.written.len(), "");
    assert_eq!(without, lead_before, "only the claim was added");
    assert_eq!(
        document.written,
        format!(
            "  - says: reports_to\n    to: {FINANCE_LEAD}\n    basis: seen\n    when: 2026-12-04\n    source: sources/notes/2026-12-04-1.md\n    quote: \"{SENTENCE}\"\n"
        )
    );

    let after = folder.read();
    assert_eq!(codes_of(&after, LEAD), Vec::<String>::new());
    let claims = &after.document(LEAD).unwrap().judgement.claims;
    let added = claims.last().unwrap();
    assert_eq!(
        (added.says.as_str(), added.source.as_str()),
        ("reports_to", made.note.as_str())
    );
    assert!(added.quote_checked);
    assert_eq!(
        claims.len(),
        before.document(LEAD).unwrap().judgement.claims.len() + 1
    );
    assert!(after.logged_sources.contains(&made.note));
    assert!(
        !overview(&after, &day(TODAY))
            .sources_unread
            .contains(&made.note)
    );
}

#[test]
fn a_said_relation_onto_an_empty_claims_list_names_the_speaker_in_its_note() {
    let folder = Folder::copy();
    let request = said(VENDOR, "decided_by", FINANCE_LEAD);
    let made = new_relation(
        &folder.read(),
        folder.text(READ_LOG_PATH).as_deref(),
        &request,
        folder.taken(),
    )
    .unwrap();
    folder.apply(&made.write);
    assert_eq!(
        folder.text(&made.note).unwrap(),
        format!("2026-12-04 \u{00B7} Claims team lead\n\n{SENTENCE}\n")
    );
    let vendor = folder.text(&format!("{VENDOR}.md")).unwrap();
    assert!(vendor.starts_with(&format!(
        "---\ntype: decision\ntitle: Vendor choice\nsummary: Which payment vendor to use.\nclaims:\n  - says: decided_by\n    to: {FINANCE_LEAD}\n    basis: said\n    by: {LEAD}\n    when: 2026-12-04\n"
    )), "{vendor}");
    let after = folder.read();
    assert_eq!(codes_of(&after, VENDOR), Vec::<String>::new());
    assert_eq!(after.document(VENDOR).unwrap().judgement.claims.len(), 1);

    let second = new_relation(
        &after,
        folder.text(READ_LOG_PATH).as_deref(),
        &request,
        folder.taken(),
    );
    assert_eq!(
        second.unwrap().note,
        "sources/notes/2026-12-04-2.md",
        "the first free number"
    );
}

#[test]
fn a_note_name_a_document_cites_is_not_given_again_while_its_file_is_missing() {
    let folder = Folder::copy();
    let request = said(VENDOR, "decided_by", FINANCE_LEAD);
    let made = new_relation(
        &folder.read(),
        folder.text(READ_LOG_PATH).as_deref(),
        &request,
        folder.taken(),
    )
    .unwrap();
    folder.apply(&made.write);
    std::fs::remove_file(folder.root.join(&made.note)).unwrap();
    let after = folder.read();
    assert!(!after.source_files.contains(&made.note));
    assert!(after.sources.contains_key(&made.note));
    let second = new_relation(
        &after,
        folder.text(READ_LOG_PATH).as_deref(),
        &request,
        folder.taken(),
    );
    assert_eq!(second.unwrap().note, "sources/notes/2026-12-04-2.md");
}

#[test]
fn a_document_made_by_hand_takes_a_relation_made_by_hand() {
    let folder = Folder::copy();
    let made = new_document(
        &folder.read(),
        "system",
        "Payment gateway",
        &day(TODAY),
        folder.taken(),
    )
    .unwrap();
    folder.apply(&made.write);
    let slug: &'static str = Box::leak(made.slug.into_boxed_str());
    let request = RelationRequest {
        basis: "seen",
        by: None,
        ..said(slug, "owned_by", FINANCE_LEAD)
    };
    let related = new_relation(&folder.read(), None, &request, folder.taken()).unwrap();
    folder.apply(&related.write);
    let after = folder.read();
    assert_eq!(codes_of(&after, slug), Vec::<String>::new());
    assert_eq!(after.document(slug).unwrap().judgement.claims.len(), 1);
    assert!(after.logged_sources.contains(&related.note));
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
#[test]
fn each_refusal_has_its_code_and_writes_nothing() {
    let folder = Folder::copy();
    let read = folder.read();
    let base = said(VENDOR, "decided_by", FINANCE_LEAD);
    let long = "word ".repeat(41);
    let cases: Vec<(RelationRequest<'_>, &str)> = vec![
        (
            RelationRequest {
                basis: "written",
                by: None,
                ..base
            },
            "written-by-hand",
        ),
        (
            RelationRequest {
                basis: "heard",
                ..base
            },
            "basis",
        ),
        (RelationRequest { by: None, ..base }, "speaker"),
        (
            RelationRequest {
                by: Some("organization/units/finance"),
                ..base
            },
            "speaker",
        ),
        (
            RelationRequest {
                by: Some("organization/roles/nobody"),
                ..base
            },
            "speaker",
        ),
        (
            RelationRequest {
                basis: "seen",
                ..base
            },
            "speaker",
        ),
        (
            RelationRequest {
                when: "2026-12-06",
                ..base
            },
            "when",
        ),
        (
            RelationRequest {
                when: "2026-02-30",
                ..base
            },
            "when",
        ),
        (
            RelationRequest {
                when: "yesterday",
                ..base
            },
            "when",
        ),
        (
            RelationRequest {
                sentence: "  ",
                ..base
            },
            "sentence",
        ),
        (
            RelationRequest {
                sentence: "one\ntwo",
                ..base
            },
            "sentence",
        ),
        (
            RelationRequest {
                sentence: "one\u{2028}two",
                ..base
            },
            "sentence",
        ),
        (
            RelationRequest {
                sentence: &long,
                ..base
            },
            "sentence",
        ),
        (
            RelationRequest {
                sentence: "ok",
                ..base
            },
            "sentence",
        ),
        (
            RelationRequest {
                from: "organization/decisions/none",
                ..base
            },
            "not-a-document",
        ),
        (
            RelationRequest {
                to: "sources/2025-06-01-claims-manual",
                ..base
            },
            "not-a-document",
        ),
        (
            RelationRequest {
                says: "owned_by",
                ..base
            },
            "relation",
        ),
        (
            RelationRequest {
                says: "threshold",
                ..base
            },
            "relation",
        ),
        (
            RelationRequest {
                to: "organization/goals/faster-refunds",
                ..base
            },
            "relation",
        ),
        (
            RelationRequest {
                from: FINANCE_LEAD,
                says: "reports_to",
                ..base
            },
            "same",
        ),
    ];
    for (request, code) in cases {
        let refused = new_relation(&read, None, &request, folder.taken()).unwrap_err();
        assert_eq!(refused.code(), code, "{request:?}");
    }
    assert!(
        new_relation(
            &read,
            None,
            &RelationRequest {
                when: TODAY,
                ..base
            },
            folder.taken()
        )
        .is_ok()
    );
    assert!(!folder.root.join("sources/notes").exists());
}

#[test]
fn a_relation_on_a_file_with_crlf_line_endings_keeps_them() {
    let crlf = "---\r\ntype: decision\r\ntitle: Refunds\r\nsummary: Who approves.\r\nclaims:\r\n  # the manual\r\n  - says: threshold\r\n    value: '300'\r\n    basis: written\r\n    when: 2025-06-01\r\n    source: sources/manual.md\r\n    quote: \"above 300 needs approval\" # copied\r\n\r\n---\r\n\r\n## Summary\r\n\r\n## Open questions\r\n\r\n## My reading\r\nMine.\r\n";
    let role = "---\ntype: role\ntitle: Lead\nsummary: Leads.\nclaims: []\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n";
    let documents = [
        ("organization/decisions/refunds", crlf),
        ("organization/roles/lead", role),
    ]
    .map(|(slug, text)| {
        (
            slug.to_string(),
            OrganizationDocument::read(text).map_err(|e| e.to_string()),
        )
    });
    let folder = judge_folder(
        documents.into(),
        |cited| {
            cited
                .into_iter()
                .map(|path| {
                    (
                        path,
                        SourceText::Squashed("above 300 needs approval".into()),
                    )
                })
                .collect()
        },
        vec!["sources/manual.md".into()],
        BTreeSet::new(),
    );
    let request = RelationRequest {
        from: "organization/decisions/refunds",
        to: "organization/roles/lead",
        by: Some("organization/roles/lead"),
        ..said(VENDOR, "decided_by", FINANCE_LEAD)
    };
    let made = new_relation(&folder, None, &request, |_| false).unwrap();
    let document = made.write.files[1].after.as_deref().unwrap();
    assert_eq!(
        document.matches('\n').count(),
        document.matches("\r\n").count()
    );
    assert!(document.contains(
        "approval\" # copied\r\n  - says: decided_by\r\n    to: organization/roles/lead\r\n"
    ));
    assert!(document.ends_with("## My reading\r\nMine.\r\n"));
    let log = made.write.files[2].after.as_deref().unwrap();
    assert_eq!(read_log_sources(log), BTreeSet::from([made.note.clone()]));
}

#[test]
fn undo_gives_back_the_three_files_byte_for_byte_and_after_an_outside_edit_changes_nothing() {
    let folder = Folder::copy();
    std::fs::write(folder.root.join(READ_LOG_PATH), "# Read log\n").unwrap();
    let before: Vec<Option<String>> = [format!("{LEAD}.md"), READ_LOG_PATH.into()]
        .iter()
        .map(|path| folder.text(path))
        .collect();
    let request = RelationRequest {
        basis: "seen",
        by: None,
        ..said(LEAD, "reports_to", FINANCE_LEAD)
    };
    let made = new_relation(
        &folder.read(),
        folder.text(READ_LOG_PATH).as_deref(),
        &request,
        folder.taken(),
    )
    .unwrap();
    folder.apply(&made.write);
    let receipt = made.write.receipt();
    assert_eq!((receipt.created.len(), receipt.changed.len()), (1, 2));

    // The note and the document are checked by their whole version; the log, which other entries
    // join and leave, by the entry the write added.
    for (edited, is_log) in [
        (made.note.clone(), false),
        (format!("{LEAD}.md"), false),
        (READ_LOG_PATH.to_string(), true),
    ] {
        let original = folder.text(&edited).unwrap();
        let changed = if is_log {
            original.replace("| person", "| somebody")
        } else {
            format!("{original} ")
        };
        assert_ne!(changed, original);
        std::fs::write(folder.root.join(&edited), changed).unwrap();
        assert_eq!(
            folder.undo(&receipt),
            Err(HandRefusal::ChangedSince(edited.clone()))
        );
        std::fs::write(folder.root.join(&edited), original).unwrap();
    }
    std::fs::remove_file(folder.root.join(&made.note)).unwrap();
    assert_eq!(
        folder.undo(&receipt),
        Err(HandRefusal::ChangedSince(made.note.clone()))
    );
    std::fs::write(
        folder.root.join(&made.note),
        made.write.files[0].after.as_deref().unwrap(),
    )
    .unwrap();

    let undo = folder.undo(&receipt).unwrap();
    folder.apply(&undo);
    let after: Vec<Option<String>> = [format!("{LEAD}.md"), READ_LOG_PATH.into()]
        .iter()
        .map(|path| folder.text(path))
        .collect();
    assert_eq!(after, before);
    assert!(folder.text(&made.note).is_none());
}

#[test]
fn undo_of_a_relation_keeps_a_later_entry_of_the_read_log_and_cuts_only_its_own() {
    let folder = Folder::copy();
    std::fs::write(folder.root.join(READ_LOG_PATH), "# Read log\n").unwrap();
    let request = RelationRequest {
        basis: "seen",
        by: None,
        ..said(LEAD, "reports_to", FINANCE_LEAD)
    };
    let made = new_relation(
        &folder.read(),
        folder.text(READ_LOG_PATH).as_deref(),
        &request,
        folder.taken(),
    )
    .unwrap();
    folder.apply(&made.write);
    let receipt = made.write.receipt();
    let later = "\n## [2026-12-05] read | 1 source | agent\n- sources/2026-11-20-shadowing.md\n";
    let logged = folder.text(READ_LOG_PATH).unwrap();
    std::fs::write(folder.root.join(READ_LOG_PATH), format!("{logged}{later}")).unwrap();

    let undo = folder.undo(&receipt).unwrap();
    folder.apply(&undo);
    assert_eq!(
        folder.text(READ_LOG_PATH).unwrap(),
        format!("# Read log\n{later}")
    );
    assert!(folder.text(&made.note).is_none());
}

#[test]
fn undo_of_a_new_document_is_refused_while_another_document_links_to_it() {
    let folder = Folder::copy();
    let made = new_document(
        &folder.read(),
        "role",
        "Payments officer",
        &day(TODAY),
        folder.taken(),
    )
    .unwrap();
    folder.apply(&made.write);
    let officer: &'static str = Box::leak(made.slug.clone().into_boxed_str());
    let receipt = made.write.receipt();
    // As the role a claim is about, and as the role who said one.
    for request in [
        RelationRequest {
            basis: "seen",
            by: None,
            ..said(VENDOR, "decided_by", officer)
        },
        RelationRequest {
            by: Some(officer),
            ..said(VENDOR, "decided_by", FINANCE_LEAD)
        },
    ] {
        let related = new_relation(
            &folder.read(),
            folder.text(READ_LOG_PATH).as_deref(),
            &request,
            folder.taken(),
        )
        .unwrap();
        folder.apply(&related.write);
        assert_eq!(
            folder.undo(&receipt),
            Err(HandRefusal::UndoLinked(VENDOR.to_string()))
        );
        assert_eq!(HandRefusal::UndoLinked(VENDOR.into()).code(), "undo-linked");
        folder.apply(&folder.undo(&related.write.receipt()).unwrap());
    }
    folder.apply(&folder.undo(&receipt).unwrap());
    assert!(folder.text(&format!("{officer}.md")).is_none());
}

#[test]
fn a_receipt_naming_a_file_no_hand_write_makes_is_refused() {
    let folder = Folder::copy();
    let made = new_document(
        &folder.read(),
        "goal",
        "Fewer chargebacks",
        &day(TODAY),
        folder.taken(),
    )
    .unwrap();
    folder.apply(&made.write);
    let mut receipt = made.write.receipt();
    receipt.created[0].path = "sources/2025-06-01-claims-manual.md".into();
    assert_eq!(folder.undo(&receipt).unwrap_err().code(), "receipt");
    let receipt = made.write.receipt();
    let undo = folder.undo(&receipt).unwrap();
    folder.apply(&undo);
    assert!(folder.text(&format!("{}.md", made.slug)).is_none());
}

const DECISIONS_GOAL: &str = "organization/goals/faster-decisions";
const MEASURES_TODAY: &str = "2026-12-20";
static MEASURES_DAY: LazyLock<Day> = LazyLock::new(|| day(MEASURES_TODAY));
const READING_SENTENCE: &str = "The export showed 9.5 days on average last week.";

/// A value of 9.5 for the measures fixture's "days to decide a claim", seen on 2026-12-18.
fn seen_reading() -> ReadingRequest<'static> {
    ReadingRequest {
        goal: DECISIONS_GOAL,
        name: "days to decide a claim",
        value: "9.5",
        basis: "seen",
        by: None,
        when: "2026-12-18",
        sample: None,
        sentence: READING_SENTENCE,
        today: &MEASURES_DAY,
    }
}

/// The measure of `goal` named `name` in the folder's measures on `today`.
fn measure_of(
    folder: &FolderRead,
    goal: &str,
    name: &str,
    today: &str,
) -> Option<organization_documents::OrganizationMeasure> {
    organization_measures(folder, &day(today))
        .goals
        .into_iter()
        .find(|measured| measured.slug == goal)?
        .measures
        .into_iter()
        .find(|measure| measure.name == name)
}

#[test]
fn a_reading_by_hand_writes_its_note_its_claim_and_the_log_from_one_read() {
    let folder = Folder::copy_of("measures-folder");
    let before = folder.read();
    let readings_before = measure_of(
        &before,
        DECISIONS_GOAL,
        "days to decide a claim",
        MEASURES_TODAY,
    )
    .unwrap()
    .readings
    .len();
    let goal_before = folder.text(&format!("{DECISIONS_GOAL}.md")).unwrap();
    // The name as typed differs in case and spacing: it is the measure the goal already carries.
    let request = ReadingRequest {
        name: "  Days to DECIDE a claim ",
        sample: Some(" 40 "),
        ..seen_reading()
    };
    let made = new_reading(&before, None, &request, folder.taken()).unwrap();
    assert_eq!(made.note, "sources/notes/2026-12-18-1.md");
    assert_eq!(made.name, "days to decide a claim");
    assert_eq!(
        made.write
            .files
            .iter()
            .map(|file| file.path.as_str())
            .collect::<Vec<_>>(),
        [
            made.note.as_str(),
            &format!("{DECISIONS_GOAL}.md"),
            READ_LOG_PATH
        ]
    );
    folder.apply(&made.write);
    assert_eq!(
        folder.text(&made.note).unwrap(),
        format!("2026-12-18\n\n{READING_SENTENCE}\n")
    );
    let receipt = made.write.receipt();
    let document = receipt
        .changed
        .iter()
        .find(|file| file.path == format!("{DECISIONS_GOAL}.md"))
        .unwrap();
    assert_eq!(
        document.written,
        format!(
            "  - says: reading\n    name: \"days to decide a claim\"\n    value: \"9.5\"\n    sample: 40\n    basis: seen\n    when: 2026-12-18\n    source: sources/notes/2026-12-18-1.md\n    quote: \"{READING_SENTENCE}\"\n"
        )
    );
    let mut without = folder.text(&format!("{DECISIONS_GOAL}.md")).unwrap();
    without.replace_range(document.at..document.at + document.written.len(), "");
    assert_eq!(without, goal_before, "only the reading was added");

    let after = folder.read();
    assert_eq!(codes_of(&after, DECISIONS_GOAL), Vec::<String>::new());
    assert!(after.logged_sources.contains(&made.note));
    let measure = measure_of(
        &after,
        DECISIONS_GOAL,
        "days to decide a claim",
        MEASURES_TODAY,
    )
    .unwrap();
    assert_eq!(measure.readings.len(), readings_before + 1);
    let added = measure
        .readings
        .iter()
        .find(|reading| reading.source == made.note)
        .unwrap();
    assert_eq!(
        (added.value.0, added.sample, added.when.as_str()),
        (9.5, Some(40), "2026-12-18")
    );
    assert_eq!(added.quote, READING_SENTENCE);
}

#[test]
fn a_measure_name_that_looks_like_yaml_is_written_as_one_quoted_name_in_one_claim() {
    let folder = Folder::copy_of("measures-folder");
    let goal_path = format!("{DECISIONS_GOAL}.md");
    let goal_before = folder.text(&goal_path).unwrap();
    let request = ReadingRequest {
        name: "days \"x\"\n---\nsays: fact: y",
        ..seen_reading()
    };
    let made = new_reading(&folder.read(), None, &request, folder.taken()).unwrap();
    assert_eq!(made.name, "days \"x\" --- says: fact: y");
    folder.apply(&made.write);
    let receipt = made.write.receipt();
    let document = receipt
        .changed
        .iter()
        .find(|file| file.path == goal_path)
        .unwrap();
    assert_eq!(
        document.written,
        format!(
            "  - says: reading\n    name: \"days \\\"x\\\" --- says: fact: y\"\n    value: \"9.5\"\n    basis: seen\n    when: 2026-12-18\n    source: {}\n    quote: \"{READING_SENTENCE}\"\n",
            made.note
        )
    );
    let mut without = folder.text(&goal_path).unwrap();
    without.replace_range(document.at..document.at + document.written.len(), "");
    assert_eq!(without, goal_before, "only the one claim was added");
    let after = folder.read();
    assert_eq!(codes_of(&after, DECISIONS_GOAL), Vec::<String>::new());
    let measure = measure_of(&after, DECISIONS_GOAL, &made.name, MEASURES_TODAY).unwrap();
    assert_eq!(measure.readings.len(), 1);
    assert_eq!(measure.readings[0].source, made.note);
}

#[test]
fn a_said_reading_under_a_new_name_makes_a_measure_with_one_reading_and_no_target() {
    let folder = Folder::copy();
    let request = ReadingRequest {
        goal: GOAL,
        name: "days to pay",
        value: "9",
        basis: "said",
        by: Some(LEAD),
        when: "2026-12-04",
        sample: None,
        sentence: "It was nine days to pay last week, she said.",
        today: &day(TODAY),
    };
    let made = new_reading(&folder.read(), None, &request, folder.taken()).unwrap();
    folder.apply(&made.write);
    assert_eq!(
        folder.text(&made.note).unwrap(),
        "2026-12-04 \u{00B7} Claims team lead\n\nIt was nine days to pay last week, she said.\n"
    );
    let after = folder.read();
    assert_eq!(codes_of(&after, GOAL), Vec::<String>::new());
    let measure = measure_of(&after, GOAL, "days to pay", TODAY).unwrap();
    assert_eq!(measure.readings.len(), 1);
    assert_eq!(measure.readings[0].by.as_deref(), Some(LEAD));
    assert_eq!(measure.verdict.kind, MeasureVerdictKind::NoTarget);
    // The neighbour: before the write the goal had no measure of that name.
    assert!(measure_of(&Folder::copy().read(), GOAL, "days to pay", TODAY).is_none());
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
#[test]
fn each_reading_refusal_has_its_code_and_a_neighbour_that_passes() {
    let folder = Folder::copy_of("measures-folder");
    let read = folder.read();
    let base = seen_reading();
    let long_name = "n".repeat(41);
    let longest_name = "n".repeat(40);
    let said = ReadingRequest {
        basis: "said",
        by: Some("organization/roles/claims-team-lead"),
        ..base
    };
    let cases: Vec<(ReadingRequest<'_>, &str, ReadingRequest<'_>)> = vec![
        (
            ReadingRequest {
                goal: "organization/goals/none",
                ..base
            },
            "not-a-document",
            base,
        ),
        (
            ReadingRequest {
                goal: "organization/roles/finance-lead",
                ..base
            },
            "not-a-goal",
            ReadingRequest {
                goal: "organization/goals/payout-total",
                ..base
            },
        ),
        (
            ReadingRequest { name: "x ", ..base },
            "measure-name",
            ReadingRequest { name: "xy", ..base },
        ),
        (
            ReadingRequest {
                name: &long_name,
                ..base
            },
            "measure-name",
            ReadingRequest {
                name: &longest_name,
                ..base
            },
        ),
        (
            ReadingRequest {
                value: "about 9",
                ..base
            },
            "not-a-number",
            ReadingRequest {
                value: " 9 ",
                ..base
            },
        ),
        (
            ReadingRequest {
                value: "3,500",
                ..base
            },
            "not-a-number",
            ReadingRequest {
                value: "-3",
                ..base
            },
        ),
        (
            ReadingRequest { value: "", ..base },
            "not-a-number",
            ReadingRequest {
                value: "0.72",
                ..base
            },
        ),
        (
            ReadingRequest {
                sample: Some("0"),
                ..base
            },
            "sample",
            ReadingRequest {
                sample: Some("1"),
                ..base
            },
        ),
        (
            ReadingRequest {
                sample: Some("2.5"),
                ..base
            },
            "sample",
            ReadingRequest {
                sample: Some(" "),
                ..base
            },
        ),
        (
            ReadingRequest {
                when: "2026-12-21",
                ..base
            },
            "when",
            ReadingRequest {
                when: MEASURES_TODAY,
                ..base
            },
        ),
        (
            ReadingRequest {
                basis: "written",
                ..base
            },
            "written-by-hand",
            said,
        ),
        (ReadingRequest { by: None, ..said }, "speaker", said),
        (
            ReadingRequest {
                by: Some("organization/roles/finance-lead"),
                ..base
            },
            "speaker",
            base,
        ),
        (
            ReadingRequest {
                sentence: "ok",
                ..base
            },
            "sentence",
            ReadingRequest {
                sentence: "okay",
                ..base
            },
        ),
    ];
    for (refused, code, neighbour) in cases {
        let answer = new_reading(&read, None, &refused, folder.taken()).unwrap_err();
        assert_eq!(answer.code(), code, "{refused:?}");
        let passed = new_reading(&read, None, &neighbour, folder.taken());
        assert!(passed.is_ok(), "{neighbour:?}: {:?}", passed.err());
    }
    assert!(!folder.root.join("sources/notes").exists());
}

#[test]
fn undo_of_a_reading_gives_back_each_file_byte_for_byte_and_after_an_edit_changes_nothing() {
    let folder = Folder::copy_of("measures-folder");
    std::fs::write(folder.root.join(READ_LOG_PATH), "# Read log\n").unwrap();
    let goal_path = format!("{DECISIONS_GOAL}.md");
    let before: Vec<Option<String>> = [goal_path.as_str(), READ_LOG_PATH]
        .iter()
        .map(|path| folder.text(path))
        .collect();
    let made = new_reading(
        &folder.read(),
        folder.text(READ_LOG_PATH).as_deref(),
        &seen_reading(),
        folder.taken(),
    )
    .unwrap();
    folder.apply(&made.write);
    let receipt = made.write.receipt();
    assert_eq!((receipt.created.len(), receipt.changed.len()), (1, 2));

    let edited = folder.text(&goal_path).unwrap();
    std::fs::write(folder.root.join(&goal_path), format!("{edited}\nMine.\n")).unwrap();
    assert_eq!(
        folder.undo(&receipt),
        Err(HandRefusal::ChangedSince(goal_path.clone()))
    );
    std::fs::write(folder.root.join(&goal_path), edited).unwrap();

    folder.apply(&folder.undo(&receipt).unwrap());
    let after: Vec<Option<String>> = [goal_path.as_str(), READ_LOG_PATH]
        .iter()
        .map(|path| folder.text(path))
        .collect();
    assert_eq!(after, before);
    assert!(folder.text(&made.note).is_none());
}

#[test]
fn a_goal_that_already_holds_a_bad_reading_takes_a_good_one() {
    let folder = Folder::copy();
    let path = folder.root.join(format!("{GOAL}.md"));
    let goal = std::fs::read_to_string(&path).unwrap();
    let bad_reading = "  - says: reading\n    name: days to pay\n    value: \"about 14\"\n    basis: said\n    by: organization/roles/claims-team-lead\n    when: 2026-11-12\n    source: sources/2026-11-12-finance-meeting.md\n    quote: \"Claims lead: My team wants refunds paid faster.\"\n";
    std::fs::write(
        &path,
        goal.replacen(
            "---\n\n## Summary",
            &format!("{bad_reading}---\n\n## Summary"),
            1,
        ),
    )
    .unwrap();
    let read = folder.read();
    assert!(codes_of(&read, GOAL).contains(&"measure-value-not-a-number".to_string()));
    let request = ReadingRequest {
        goal: GOAL,
        name: "days to pay",
        value: "12",
        basis: "seen",
        by: None,
        when: "2026-12-04",
        sample: None,
        sentence: READING_SENTENCE,
        today: &day(TODAY),
    };
    let made = new_reading(&read, None, &request, folder.taken());
    assert!(made.is_ok(), "{:?}", made.err());
    // The neighbour: the same bad value typed by hand is refused before anything is judged.
    let bad = new_reading(
        &read,
        None,
        &ReadingRequest {
            value: "about 14",
            ..request
        },
        folder.taken(),
    );
    assert_eq!(bad.unwrap_err().code(), "not-a-number");
}

/// The measures fixture's "share decided first time" has values and no target.
const UNTARGETED: &str = "share decided first time";
const TARGET_SENTENCE: &str = "The sponsor wants 70 percent decided first time by January.";

/// At least 70 for "share decided first time", judged on 2027-01-31, seen today.
fn seen_target() -> TargetRequest<'static> {
    TargetRequest {
        goal: DECISIONS_GOAL,
        name: UNTARGETED,
        bound: "at_least",
        value: "70",
        judged: Some("2027-01-31"),
        basis: "seen",
        by: None,
        sentence: TARGET_SENTENCE,
        today: &MEASURES_DAY,
    }
}

#[test]
fn a_target_by_hand_writes_its_note_its_claim_and_the_log_and_the_measure_is_judged_against_it() {
    let folder = Folder::copy_of("measures-folder");
    let before = folder.read();
    let measure_before = measure_of(&before, DECISIONS_GOAL, UNTARGETED, MEASURES_TODAY).unwrap();
    assert!(measure_before.target.is_none());
    assert_eq!(measure_before.verdict.kind, MeasureVerdictKind::NoTarget);
    let goal_path = format!("{DECISIONS_GOAL}.md");
    let goal_before = folder.text(&goal_path).unwrap();
    // The name as typed differs in case: it is the measure the goal already carries.
    let request = TargetRequest {
        name: "Share Decided First Time",
        ..seen_target()
    };
    let made = new_target(&before, None, &request, folder.taken()).unwrap();
    assert_eq!(made.note, "sources/notes/2026-12-20-1.md");
    assert_eq!(made.name, UNTARGETED);
    assert_eq!(
        made.write
            .files
            .iter()
            .map(|file| file.path.as_str())
            .collect::<Vec<_>>(),
        [made.note.as_str(), goal_path.as_str(), READ_LOG_PATH]
    );
    folder.apply(&made.write);
    assert_eq!(
        folder.text(&made.note).unwrap(),
        format!("2026-12-20\n\n{TARGET_SENTENCE}\n")
    );
    let receipt = made.write.receipt();
    let document = receipt
        .changed
        .iter()
        .find(|file| file.path == goal_path)
        .unwrap();
    assert_eq!(
        document.written,
        format!(
            "  - says: at_least\n    name: \"{UNTARGETED}\"\n    value: \"70\"\n    judged: 2027-01-31\n    basis: seen\n    when: 2026-12-20\n    source: sources/notes/2026-12-20-1.md\n    quote: \"{TARGET_SENTENCE}\"\n"
        )
    );
    let mut without = folder.text(&goal_path).unwrap();
    without.replace_range(document.at..document.at + document.written.len(), "");
    assert_eq!(without, goal_before, "only the target was added");

    let after = folder.read();
    assert_eq!(codes_of(&after, DECISIONS_GOAL), Vec::<String>::new());
    assert!(after.logged_sources.contains(&made.note));
    let measure = measure_of(&after, DECISIONS_GOAL, UNTARGETED, MEASURES_TODAY).unwrap();
    let target = measure.target.unwrap();
    assert_eq!(
        (
            target.bound,
            target.value.0,
            target.judged.as_deref(),
            target.quote.as_str()
        ),
        (
            TargetBound::AtLeast,
            70.0,
            Some("2027-01-31"),
            TARGET_SENTENCE
        )
    );
    assert_eq!(measure.verdict.kind, MeasureVerdictKind::NotYet);
    assert_eq!(measure.readings, measure_before.readings);
}

#[test]
fn a_said_target_with_no_judged_day_names_its_speaker_and_carries_no_judged_key() {
    let folder = Folder::copy_of("measures-folder");
    let request = TargetRequest {
        bound: "at_most",
        value: "40",
        judged: Some("  "),
        basis: "said",
        by: Some("organization/roles/claims-team-lead"),
        ..seen_target()
    };
    let made = new_target(&folder.read(), None, &request, folder.taken()).unwrap();
    folder.apply(&made.write);
    assert_eq!(
        folder.text(&made.note).unwrap(),
        format!("2026-12-20 \u{00B7} Claims team lead\n\n{TARGET_SENTENCE}\n")
    );
    let written = &made.write.receipt().changed[0].written;
    assert!(written.starts_with("  - says: at_most\n"), "{written}");
    assert!(!written.contains("judged"), "{written}");
    let measure = measure_of(&folder.read(), DECISIONS_GOAL, UNTARGETED, MEASURES_TODAY).unwrap();
    let target = measure.target.unwrap();
    assert_eq!((target.bound, target.judged), (TargetBound::AtMost, None));
    assert_eq!(
        target.by.as_deref(),
        Some("organization/roles/claims-team-lead")
    );
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
#[test]
fn each_target_refusal_has_its_code_and_a_neighbour_that_passes() {
    let folder = Folder::copy_of("measures-folder");
    let read = folder.read();
    let base = seen_target();
    let said = TargetRequest {
        basis: "said",
        by: Some("organization/roles/claims-team-lead"),
        ..base
    };
    let cases: Vec<(TargetRequest<'_>, &str, TargetRequest<'_>)> = vec![
        (
            TargetRequest {
                goal: "organization/goals/none",
                ..base
            },
            "not-a-document",
            base,
        ),
        (
            TargetRequest {
                goal: "organization/roles/finance-lead",
                ..base
            },
            "not-a-goal",
            base,
        ),
        (
            TargetRequest {
                name: "days to pay",
                ..base
            },
            "not-a-measure",
            base,
        ),
        // A measure whose target already stands is not given a second one.
        (
            TargetRequest {
                name: "days to decide a claim",
                ..base
            },
            "has-target",
            base,
        ),
        (
            TargetRequest {
                bound: "reading",
                ..base
            },
            "bound",
            TargetRequest {
                bound: "at_most",
                ..base
            },
        ),
        (
            TargetRequest {
                value: "about 70",
                ..base
            },
            "not-a-number",
            TargetRequest {
                value: " 70 ",
                ..base
            },
        ),
        (
            TargetRequest {
                value: "70%",
                ..base
            },
            "not-a-number",
            TargetRequest {
                value: "0.7",
                ..base
            },
        ),
        (
            TargetRequest {
                judged: Some("end of January"),
                ..base
            },
            "judged-day",
            TargetRequest {
                judged: None,
                ..base
            },
        ),
        (
            TargetRequest {
                judged: Some("2027-02-30"),
                ..base
            },
            "judged-day",
            TargetRequest {
                judged: Some("2027-02-28"),
                ..base
            },
        ),
        (
            TargetRequest {
                basis: "written",
                ..base
            },
            "written-by-hand",
            said,
        ),
        (TargetRequest { by: None, ..said }, "speaker", said),
        (
            TargetRequest {
                sentence: "ok",
                ..base
            },
            "sentence",
            TargetRequest {
                sentence: "okay",
                ..base
            },
        ),
    ];
    for (refused, code, neighbour) in cases {
        let answer = new_target(&read, None, &refused, folder.taken()).unwrap_err();
        assert_eq!(answer.code(), code, "{refused:?}");
        let passed = new_target(&read, None, &neighbour, folder.taken());
        assert!(passed.is_ok(), "{neighbour:?}: {:?}", passed.err());
    }
    assert!(!folder.root.join("sources/notes").exists());
}

#[test]
fn a_target_set_by_hand_refuses_a_second_and_its_undo_gives_back_each_file_byte_for_byte() {
    let folder = Folder::copy_of("measures-folder");
    std::fs::write(folder.root.join(READ_LOG_PATH), "# Read log\n").unwrap();
    let goal_path = format!("{DECISIONS_GOAL}.md");
    let paths = [goal_path.as_str(), READ_LOG_PATH];
    let before: Vec<Option<String>> = paths.iter().map(|path| folder.text(path)).collect();
    let made = new_target(
        &folder.read(),
        folder.text(READ_LOG_PATH).as_deref(),
        &seen_target(),
        folder.taken(),
    )
    .unwrap();
    folder.apply(&made.write);
    let receipt = made.write.receipt();
    assert_eq!((receipt.created.len(), receipt.changed.len()), (1, 2));
    let second = new_target(&folder.read(), None, &seen_target(), folder.taken());
    assert_eq!(second.unwrap_err().code(), "has-target");

    let edited = folder.text(&goal_path).unwrap();
    std::fs::write(folder.root.join(&goal_path), format!("{edited}\nMine.\n")).unwrap();
    assert_eq!(
        folder.undo(&receipt),
        Err(HandRefusal::ChangedSince(goal_path.clone()))
    );
    std::fs::write(folder.root.join(&goal_path), edited).unwrap();

    folder.apply(&folder.undo(&receipt).unwrap());
    let after: Vec<Option<String>> = paths.iter().map(|path| folder.text(path)).collect();
    assert_eq!(after, before);
    assert!(folder.text(&made.note).is_none());
    let measure = measure_of(&folder.read(), DECISIONS_GOAL, UNTARGETED, MEASURES_TODAY).unwrap();
    assert_eq!(measure.verdict.kind, MeasureVerdictKind::NoTarget);
}

/// What the form answers when a person states `from` `says` `to` as seen in the flow fixture folder.
fn flow_relation(from: &'static str, says: &'static str, to: &'static str) -> Vec<String> {
    let folder = Folder::copy_of("flow-folder");
    let read = folder.read();
    let request = RelationRequest {
        basis: "seen",
        by: None,
        ..said(from, says, to)
    };
    match new_relation(
        &read,
        folder.text(READ_LOG_PATH).as_deref(),
        &request,
        folder.taken(),
    ) {
        Err(HandRefusal::Judged(problems)) => {
            problems.into_iter().map(|problem| problem.code).collect()
        }
        // Taken, or refused for another reason: a value the assertion shows beside the codes.
        other => vec![format!("not judged: {:?}", other.map(|_| ()))],
    }
}

#[test]
fn a_part_of_that_closes_a_ring_is_refused_at_the_form_with_the_order_rule_s_code() {
    // The check step is part of the claims process; the process part of its own step closes a ring.
    assert_eq!(
        flow_relation(
            "organization/work/handle-a-damage-claim",
            "part_of",
            "organization/work/check-the-policy"
        ),
        ["part-of-ring"]
    );
}

#[test]
fn a_then_across_two_processes_is_refused_at_the_form_with_the_order_rule_s_code() {
    assert_eq!(
        flow_relation(
            "organization/work/enter-the-details",
            "then",
            "organization/work/check-the-policy"
        ),
        ["then-across-processes"]
    );
}

const LEDGER_ACCESS: &str = "organization/commitments/ledger-access";
const LEDGER_SENTENCE: &str = "I opened the ledger with my own login.";

/// The ledger access the fixture promised on 2026-11-12, seen to have come.
fn seen_ledger_access() -> ClosingRequest<'static> {
    ClosingRequest {
        promise: LEDGER_ACCESS,
        state: "done",
        basis: "seen",
        by: None,
        when: "2026-12-04",
        sentence: LEDGER_SENTENCE,
        today: &REQUEST_DAY,
    }
}

/// The open promises Today lists, and whether its risks name the ledger access.
fn promises_today(folder: &FolderRead) -> (Vec<String>, bool) {
    let shown = organization_today(folder, &REQUEST_DAY, None, None);
    let promises = shown
        .promises
        .iter()
        .map(|promise| promise.commitment.slug.clone())
        .collect();
    let is_a_risk = shown
        .risks
        .iter()
        .flat_map(|risk| &risk.about)
        .any(|about| about.slug == LEDGER_ACCESS);
    (promises, is_a_risk)
}

#[test]
fn a_promise_closed_by_hand_leaves_today_and_comes_back_with_undo() {
    for state in ["done", "dropped"] {
        let folder = Folder::copy();
        let path = format!("{LEDGER_ACCESS}.md");
        let document_before = folder.text(&path).unwrap();
        let before = promises_today(&folder.read());
        assert!(before.0.contains(&LEDGER_ACCESS.to_string()) && before.1);

        let request = ClosingRequest {
            state,
            ..seen_ledger_access()
        };
        let made = close_promise(&folder.read(), None, &request, folder.taken()).unwrap();
        folder.apply(&made.write);
        let document = folder.text(&path).unwrap();
        let claim = format!(
            "  - says: state\n    value: \"{state}\"\n    basis: seen\n    when: 2026-12-04\n    source: {}\n    quote: \"{LEDGER_SENTENCE}\"\n",
            made.note
        );
        assert_eq!(document.matches(&claim).count(), 1);
        assert_eq!(document.replace(&claim, ""), document_before);
        let after = promises_today(&folder.read());
        assert!(!after.0.contains(&LEDGER_ACCESS.to_string()) && !after.1);
        assert_eq!(after.0.len(), before.0.len() - 1, "only this one left");

        folder.apply(&folder.undo(&made.write.receipt()).unwrap());
        assert_eq!(folder.text(&path).unwrap(), document_before);
        assert_eq!(promises_today(&folder.read()), before);
    }
}

#[test]
fn two_hand_writes_are_undone_in_either_order_and_neither_is_undone_twice() {
    for first_undone in [0, 1] {
        let folder = Folder::copy();
        std::fs::write(folder.root.join(READ_LOG_PATH), "# Read log\n").unwrap();
        let paths = [LEDGER_ACCESS, LEAD].map(|slug| format!("{slug}.md"));
        let before = paths.each_ref().map(|path| folder.text(path));

        let request = seen_ledger_access();
        let log = folder.text(READ_LOG_PATH);
        let closed =
            close_promise(&folder.read(), log.as_deref(), &request, folder.taken()).unwrap();
        folder.apply(&closed.write);
        let request = RelationRequest {
            basis: "seen",
            by: None,
            ..said(LEAD, "reports_to", FINANCE_LEAD)
        };
        let log = folder.text(READ_LOG_PATH);
        let related =
            new_relation(&folder.read(), log.as_deref(), &request, folder.taken()).unwrap();
        folder.apply(&related.write);

        let receipts = [closed.write.receipt(), related.write.receipt()];
        folder.apply(&folder.undo(&receipts[first_undone]).unwrap());
        assert!(folder.undo(&receipts[first_undone]).is_err());
        folder.apply(&folder.undo(&receipts[1 - first_undone]).unwrap());
        assert_eq!(folder.text(READ_LOG_PATH).unwrap(), "# Read log\n");
        assert_eq!(paths.each_ref().map(|path| folder.text(path)), before);
    }
}

#[test]
fn each_refusal_of_an_end_has_its_code_and_a_neighbour_that_passes() {
    let folder = Folder::copy();
    let read = folder.read();
    let base = seen_ledger_access();
    let cases = [
        (
            ClosingRequest {
                promise: "organization/commitments/nothing",
                ..base
            },
            "not-a-document",
            base,
        ),
        (
            ClosingRequest {
                promise: VENDOR,
                ..base
            },
            "not-a-promise",
            base,
        ),
        (
            ClosingRequest {
                state: "promised",
                ..base
            },
            "not-an-end",
            ClosingRequest {
                state: "dropped",
                ..base
            },
        ),
        (
            ClosingRequest {
                when: "2026-11-11",
                ..base
            },
            "newer-state",
            ClosingRequest {
                when: "2026-11-12",
                ..base
            },
        ),
        (
            ClosingRequest {
                when: "2026-12-06",
                ..base
            },
            "when",
            ClosingRequest {
                when: TODAY,
                ..base
            },
        ),
        (
            ClosingRequest {
                basis: "said",
                ..base
            },
            "speaker",
            ClosingRequest {
                basis: "said",
                by: Some(FINANCE_LEAD),
                ..base
            },
        ),
        (
            ClosingRequest {
                sentence: "It",
                ..base
            },
            "sentence",
            ClosingRequest {
                sentence: "Done",
                ..base
            },
        ),
    ];
    for (refused, code, neighbour) in cases {
        let answer = close_promise(&read, None, &refused, folder.taken()).unwrap_err();
        assert_eq!(answer.code(), code, "{refused:?}");
        let passed = close_promise(&read, None, &neighbour, folder.taken());
        assert!(passed.is_ok(), "{neighbour:?}: {:?}", passed.err());
    }

    let made = close_promise(&read, None, &base, folder.taken()).unwrap();
    folder.apply(&made.write);
    let again = close_promise(&folder.read(), None, &base, folder.taken()).unwrap_err();
    assert_eq!(again, HandRefusal::AlreadyClosed("done".to_string()));
}
