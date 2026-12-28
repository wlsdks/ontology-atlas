#![allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    clippy::panic,
    reason = "a test: a bad case should fail loudly"
)]

use std::sync::Arc;

use confined_files::{MemoryFileIn, MemoryFolder};
use open_folder::{Cancellation, FolderMessage, OpenFolder};
use vault_document::frontmatter::Frontmatter;
use vault_document::{Document, DocumentCache, LoadedVault, ReferenceIndex, count_vault_issues};

use super::code_entry::code_entry;
use super::*;

struct Held {
    folder: OpenFolder,
    files: Arc<MemoryFolder>,
}

fn file(path: &str, text: Option<&str>) -> MemoryFileIn {
    MemoryFileIn {
        relative: path.to_string(),
        modified_ms: 1_750_000_000_000,
        bytes: text.map(|text| text.as_bytes().to_vec()),
    }
}

fn held(files: &[(&str, &str)]) -> Held {
    let sent = files.iter().map(|(path, text)| file(path, Some(text)));
    let files = MemoryFolder::new(sent.collect()).unwrap();
    let mut folder = OpenFolder::new(files.root(), 1);
    folder.open(&Cancellation::default(), &mut |_: FolderMessage| {});
    Held { folder, files }
}

impl Held {
    fn ask(&self, question: ValidationQuestion) -> Result<ValidationAnswer, &'static str> {
        ask(&self.folder, question).answer()
    }

    fn counts(&self) -> ProblemCounts {
        match self.ask(ValidationQuestion::Counts) {
            Ok(ValidationAnswer::Counts(counts)) => counts,
            other => panic!("{other:?}"),
        }
    }

    fn problems(&self, slug: &str, draft: Option<DocumentDraft>) -> DocumentProblems {
        let slug = slug.to_string();
        match self.ask(ValidationQuestion::Document { slug, draft }) {
            Ok(ValidationAnswer::Document(problems)) => problems,
            other => panic!("{other:?}"),
        }
    }

    fn codes(&self, slug: &str, draft: Option<DocumentDraft>) -> Vec<&'static str> {
        let issues = self.problems(slug, draft).issues;
        issues.into_iter().map(|issue| issue.code).collect()
    }

    /// Whether the documents page's own list holds exactly `slugs`.
    fn lists_as_concepts(&self, slugs: &[&str]) -> bool {
        let ask = ValidationQuestion::Lists {
            preferred: DocumentCollection::Ontology,
            address: None,
        };
        let notes = self.folder.notes().iter();
        let wanted = PositionSet::of(notes.map(|note| slugs.contains(&&*note.slug)));
        match self.ask(ask) {
            Ok(ValidationAnswer::Lists(lists)) => lists.concepts == wanted,
            other => panic!("{other:?}"),
        }
    }

    fn reviews(&self) -> Vec<ReviewQueueRow> {
        match self.ask(ValidationQuestion::Reviews) {
            Ok(ValidationAnswer::Reviews { rows, .. }) => rows,
            other => panic!("{other:?}"),
        }
    }

    /// The documents whose approval still describes them.
    fn current(&self) -> Vec<String> {
        match self.ask(ValidationQuestion::Reviews) {
            Ok(ValidationAnswer::Reviews { current, .. }) => current,
            other => panic!("{other:?}"),
        }
    }

    fn standing(&self, slug: &str) -> ReviewStanding {
        let slug = slug.to_string();
        match self.ask(ValidationQuestion::Review { slug }) {
            Ok(ValidationAnswer::Review { standing }) => standing,
            other => panic!("{other:?}"),
        }
    }

    /// Changes a file behind the held folder, as a save the watcher has not told it about.
    fn write(&self, path: &str, text: Option<&str>) {
        self.files.write(vec![file(path, text)]).unwrap();
    }
}

const UID: [&str; 4] = [
    "00000000-0000-4000-8000-000000000001",
    "00000000-0000-4000-8000-000000000002",
    "00000000-0000-4000-8000-000000000003",
    "00000000-0000-4000-8000-000000000004",
];
const DEFINED: &str = "Turns the items a shopper picked into an order the shop can ship.\n\n## Includes\n- Totals\n\n## Excludes\n- Refunds\n\n## Uncertainty\n- Nothing read of the tax table.\n";

fn concept(kind: &str, uid: &str, keys: &str, body: &str) -> String {
    format!("---\nkind: {kind}\nuid: {uid}\ntitle: Checkout\n{keys}---\n{body}")
}

/// Two notes that share a slug and an identity, a reference to nothing, a thin body, a broken
/// line, and a contained concept without a domain.
fn faulty() -> Held {
    let project = concept(
        "project",
        UID[0],
        "capabilities: [capabilities/contained]\n",
        "",
    );
    let dangling = concept(
        "capability",
        UID[1],
        "domain: domains/gone\nelements: [src/pay.ts, elements/gone]\nslug: shared\n",
        "",
    );
    let twin = concept(
        "capability",
        UID[1],
        "domain: domains/gone\nslug: shared\nthis line is broken\n",
        DEFINED,
    );
    let contained = concept("capability", UID[2], "", DEFINED);
    let orphan = concept(
        "domain",
        UID[3],
        "relation_notes: {capabilities/else: it needs it}\n",
        DEFINED,
    );
    held(&[
        ("shop.md", &project),
        ("capabilities/dangling.md", &dangling),
        ("capabilities/twin.md", &twin),
        ("capabilities/contained.md", &contained),
        ("domains/orphan.md", &orphan),
    ])
}

#[test]
fn the_count_is_the_one_an_agent_reads() {
    let folder = faulty();
    let vault = LoadedVault::load(&folder.files.root(), &DocumentCache::new()).unwrap();
    let documents = vault.documents();
    let agents = count_vault_issues(documents, &ReferenceIndex::new(documents));
    let counts = folder.counts();
    assert_eq!(
        (counts.errors as usize, counts.warnings as usize),
        (agents.errors, agents.warnings)
    );
    assert_eq!(counts.documents_with_errors, 3);
    assert!(counts.warnings > 3, "{counts:?}");
}

#[test]
fn the_documents_with_an_error_are_named_by_their_own_title_or_not_at_all() {
    let folder = faulty();
    let counts = folder.counts();
    let named: Vec<&str> = counts.with_errors.iter().map(|note| &*note.slug).collect();
    assert_eq!(named.len(), counts.documents_with_errors as usize);
    for slug in &named {
        let issues = folder.problems(slug, None).issues;
        assert_eq!(issues[0].severity, IssueSeverity::Error, "{slug}");
    }

    let untitled = held(&[
        ("broken.md", "---\nnot a key\n---\nText.\n"),
        ("named.md", "---\ntitle: Monday\nnot a key\n---\nText.\n"),
    ]);
    let titles: Vec<Option<String>> = untitled
        .counts()
        .with_errors
        .into_iter()
        .map(|note| note.title)
        .collect();
    assert_eq!(titles, [None, Some("Monday".to_string())]);
}

#[test]
fn the_named_documents_stop_at_a_screenful_and_the_count_does_not() {
    let names: Vec<String> = (0..23).map(|index| format!("note-{index:02}.md")).collect();
    let files: Vec<(&str, &str)> = names
        .iter()
        .map(|name| (name.as_str(), "---\nnot a key\n---\nText.\n"))
        .collect();
    let counts = held(&files).counts();
    assert_eq!(
        (counts.documents_with_errors, counts.with_errors.len()),
        (23, 20)
    );
}

#[test]
fn every_finding_counted_is_listed_on_its_document() {
    let folder = faulty();
    let slugs: Vec<String> = folder
        .folder
        .notes()
        .iter()
        .map(|note| note.slug.to_string())
        .collect();
    let listed: usize = slugs
        .iter()
        .map(|slug| folder.problems(slug, None))
        .map(|problems| problems.issues.len() + problems.dangling.len())
        .sum();
    let counts = folder.counts();
    assert_eq!(
        u32::try_from(listed).unwrap(),
        counts.errors + counts.warnings
    );
    assert_eq!(folder.codes("capabilities/contained", None), [""; 0]);
    let twin = folder.codes("capabilities/twin", None);
    assert_eq!(
        twin,
        [
            "malformed-frontmatter-line",
            "duplicate-slug",
            "duplicate-uid",
            "slug-outside-kind-folder"
        ]
    );
    assert_eq!(
        folder.problems("capabilities/dangling", None).dangling,
        ["domains/gone", "elements/gone"]
    );
    assert_eq!(
        folder.codes("domains/orphan", None),
        ["orphaned-relation-note"]
    );
}

#[test]
fn a_persons_own_note_is_not_counted_and_its_unread_line_is() {
    let folder = held(&[
        (
            "diary.md",
            "---\ntitle: Monday\ndescribes: [someone]\n---\nText.\n",
        ),
        ("plain.md", "# No frontmatter\n"),
    ]);
    let nothing = ProblemCounts {
        errors: 0,
        warnings: 0,
        documents_with_errors: 0,
        with_errors: Vec::new(),
    };
    assert_eq!(folder.counts(), nothing);
    assert!(folder.problems("diary", None).dangling.is_empty());

    let broken = held(&[("diary.md", "---\ntitle: Monday\nnot a key\n---\nText.\n")]);
    assert_eq!(broken.counts().errors, 1);
    assert_eq!(broken.codes("diary", None), ["malformed-frontmatter-line"]);
}

#[test]
fn a_file_whose_frontmatter_never_closes_is_named_and_stays_in_the_list_of_concepts() {
    let folder = held(&[
        (
            "capabilities/pay.md",
            "---\nkind: capability\ntitle: Pay\n\n# Pay\n",
        ),
        ("notes.md", "# Notes\n"),
        ("wiki/page.md", "---\ntitle: Page\n\n# Page\n"),
    ]);
    let vault = LoadedVault::load(&folder.files.root(), &DocumentCache::new()).unwrap();
    let documents = vault.documents();
    let agents = count_vault_issues(documents, &ReferenceIndex::new(documents));
    let counts = folder.counts();
    assert_eq!(
        (counts.errors as usize, counts.warnings as usize),
        (agents.errors, agents.warnings)
    );
    let named: Vec<&str> = counts.with_errors.iter().map(|note| &*note.slug).collect();
    assert_eq!(named, ["capabilities/pay", "wiki/page"]);
    assert_eq!(
        folder.codes("capabilities/pay", None),
        ["unclosed-frontmatter"]
    );
    assert!(folder.lists_as_concepts(&["capabilities/pay"]));
}

#[test]
fn a_kind_no_one_can_read_keeps_its_document_in_the_list_of_concepts() {
    let folder = held(&[
        ("capabilities/typo.md", "---\nkind: capabilty\n---\n"),
        ("capabilities/empty.md", "---\nkind:\n---\n"),
        ("README.md", "---\nkind: vault-readme\n---\n"),
        ("wiki/page.md", "---\nkind: page\n---\n"),
        ("diary.md", "---\ntitle: Monday\n---\n"),
    ]);
    assert!(folder.lists_as_concepts(&["capabilities/empty", "capabilities/typo"]));
}

#[test]
fn a_page_of_repeated_fixes_is_no_fault_by_either_count() {
    let pages = [
        (
            "repeated-fixes/overview.md",
            include_str!("../../../../../tests/fixtures/repeated-fixes/overview.md"),
        ),
        (
            "repeated-fixes/same-count-different-numbers.md",
            include_str!(
                "../../../../../tests/fixtures/repeated-fixes/same-count-different-numbers.md"
            ),
        ),
    ];
    let folder = held(&pages);
    let vault = LoadedVault::load(&folder.files.root(), &DocumentCache::new()).unwrap();
    let documents = vault.documents();
    let agents = count_vault_issues(documents, &ReferenceIndex::new(documents));
    assert_eq!((agents.errors, agents.warnings), (0, 0));
    assert_eq!(folder.counts().warnings, 0);
    assert_eq!(
        folder.codes("repeated-fixes/same-count-different-numbers", None),
        [""; 0]
    );
}

#[test]
fn a_kind_being_tried_is_judged_as_it_would_be_saved() {
    let keys = "slug: capabilities/checkout\ndomain: domains/shop\n";
    let note = concept("capability", UID[0], keys, DEFINED);
    let domain = concept("domain", UID[1], "", DEFINED);
    let folder = held(&[
        ("capabilities/checkout.md", &note),
        ("domains/shop.md", &domain),
    ]);
    let draft = |kind: &str, domain: &str, moves_to: Option<&str>| {
        Some(DocumentDraft {
            kind: kind.to_string(),
            domain: domain.to_string(),
            moves_to: moves_to.map(String::from),
        })
    };
    let codes = |draft| folder.codes("capabilities/checkout", draft);
    assert_eq!(codes(None), [""; 0]);
    assert_eq!(
        codes(draft("capability", "", None)),
        ["missing-expected-field"]
    );
    assert_eq!(
        codes(draft("thing", "domains/shop", None)),
        ["unknown-kind"]
    );
    assert_eq!(
        codes(draft("element", "domains/shop", None)),
        ["slug-outside-kind-folder"]
    );
    let moved = draft("element", "domains/shop", Some("elements/checkout"));
    assert_eq!(codes(moved), [""; 0]);
    assert_eq!(
        folder
            .ask(ValidationQuestion::Document {
                slug: "gone".to_string(),
                draft: None
            })
            .unwrap_err(),
        NOTE_UNKNOWN
    );
}

#[test]
fn an_entry_in_another_kinds_list_is_misfiled_and_resolves_as_the_page_opens_it() {
    let project = concept(
        "project",
        UID[0],
        "capabilities: [shop, checkout, named, gone]\ndomain: checkout\n",
        "",
    );
    let named = concept("element", UID[3], "slug: named\ndomain: shop\n", DEFINED);
    let folder = held(&[
        ("p.md", &project),
        ("domains/shop.md", &concept("domain", UID[1], "", DEFINED)),
        (
            "capabilities/checkout.md",
            &concept("capability", UID[2], "domain: shop\n", DEFINED),
        ),
        ("elements/other.md", &named),
    ]);
    let problems = folder.problems("p", None);
    let misfiled: Vec<_> = problems
        .misfiled
        .iter()
        .map(|entry| (entry.key, entry.token.as_str(), entry.kind.as_str()))
        .collect();
    assert_eq!(
        misfiled,
        [
            ("capabilities", "shop", "domain"),
            ("capabilities", "named", "element"),
            ("domain", "checkout", "capability"),
        ]
    );
    assert_eq!(problems.dangling, ["gone"]);
}

#[test]
fn lists_and_gaps_name_documents_by_their_place() {
    let folder = held(&[
        (
            "architecture.md",
            "---\nkind: document\narchitecture_schema: architecture-profile/v1\n---\n",
        ),
        (
            "capabilities/pay.md",
            "---\nkind: capability\ntitle: Pay\n---\n",
        ),
        ("guide.md", "# Guide\n"),
        ("ontology/notes.md", "# Beside the packaged folder\n"),
    ]);
    let order: Vec<&str> = folder
        .folder
        .notes()
        .iter()
        .map(|note| note.slug.as_ref())
        .collect();
    assert_eq!(
        order,
        [
            "architecture",
            "capabilities/pay",
            "guide",
            "ontology/notes"
        ]
    );
    let lists = |preferred, address: Option<&str>| {
        let address = address.map(String::from);
        match folder.ask(ValidationQuestion::Lists { preferred, address }) {
            Ok(ValidationAnswer::Lists(lists)) => lists,
            other => panic!("{other:?}"),
        }
    };
    let found = lists(DocumentCollection::Guides, Some("ontology/guide"));
    assert_eq!(found.concepts, PositionSet::of([true, true, false, false]));
    assert_eq!(found.ontology, PositionSet::of([false, true, false, true]));
    assert_eq!(found.opens_on, DocumentCollection::Guides);
    assert_eq!(found.profiles, ["architecture"]);
    assert_eq!(found.address.as_deref(), Some("guide"));
    let elsewhere = lists(DocumentCollection::Ontology, Some("gone"));
    assert_eq!(elsewhere.address.as_deref(), Some("gone"));

    match folder.ask(ValidationQuestion::Gaps) {
        Ok(ValidationAnswer::Gaps(gaps)) => {
            let pay_alone = PositionSet::of([false, true, false, false]);
            assert_eq!(
                (gaps.definition, gaps.domain),
                (pay_alone.clone(), pay_alone)
            );
        }
        other => panic!("{other:?}"),
    }
}

/// The mark says that no Atlas tool an agent can call wrote the approval; the answer says whether
/// the document still reads as it did then, and never who approved it.
#[test]
fn an_approval_stands_until_the_document_says_something_else() {
    let body = "The meaning a person read.\n";
    let folder = held(&[
        (
            "capabilities/a.md",
            &concept("capability", UID[0], "", body),
        ),
        (
            "capabilities/raised.md",
            &concept(
                "capability",
                UID[1],
                "review_state: human_decides\nreview_note: which tax?\n",
                body,
            ),
        ),
        (
            "capabilities/by-hand.md",
            &concept("capability", UID[2], "review_state: confirmed\n", body),
        ),
    ]);
    let slug = "capabilities/a".to_string();
    let digest = match folder.ask(ValidationQuestion::ReviewDigest { slug }) {
        Ok(ValidationAnswer::ReviewDigest { digest }) => digest,
        other => panic!("{other:?}"),
    };
    let raised = ReviewQueueRow {
        slug: "capabilities/raised".to_string(),
        title: "Checkout".to_string(),
        reason: ReviewQueueReason::Raised,
        note: Some("which tax?".to_string()),
        reviewed_by: None,
    };
    assert_eq!(folder.reviews(), [raised]);
    assert_eq!(
        folder.standing("capabilities/a"),
        ReviewStanding::NotConfirmed
    );
    assert_eq!(
        folder.standing("capabilities/by-hand"),
        ReviewStanding::Unknown
    );
    assert!(folder.current().is_empty(), "an approval with no binding");

    let keys = format!("review_state: confirmed\nreviewed_by: Kim\nreviewed_digest: {digest}\n");
    let approved = held(&[
        (
            "capabilities/a.md",
            &concept("capability", UID[0], &keys, body),
        ),
        ("capabilities/raised.md", "---\nkind: capability\n---\n"),
    ]);
    assert_eq!(approved.standing("capabilities/a"), ReviewStanding::Current);
    assert_eq!(approved.reviews(), []);
    assert_eq!(approved.current(), ["capabilities/a"]);

    approved.write(
        "capabilities/a.md",
        Some(&concept("capability", UID[0], &keys, "Something else.\n")),
    );
    assert_eq!(
        approved.standing("capabilities/a"),
        ReviewStanding::ChangedSinceReview
    );
    let row = approved.reviews().pop().unwrap();
    assert_eq!(row.reason, ReviewQueueReason::ChangedSinceReview);
    assert_eq!(row.reviewed_by.as_deref(), Some("Kim"));
    assert!(approved.current().is_empty());

    approved.write("capabilities/a.md", None);
    assert_eq!(
        approved.standing("capabilities/a"),
        ReviewStanding::Unreadable
    );
    assert_eq!(
        approved.reviews().pop().unwrap().reason,
        ReviewQueueReason::Unverifiable
    );
}

/// `reviewed_at` holds a day in older documents and the moment of the review, with its zone, in
/// those the app writes: no reader takes one for a mistake, and neither moves the binding.
#[test]
fn a_review_may_name_its_day_or_its_moment() {
    let slug = "capabilities/a";
    let with = |keys: &str| {
        held(&[(
            "capabilities/a.md",
            &concept("capability", UID[0], keys, DEFINED),
        )])
    };
    let digest = |folder: &Held| match folder.ask(ValidationQuestion::ReviewDigest {
        slug: slug.to_string(),
    }) {
        Ok(ValidationAnswer::ReviewDigest { digest }) => digest,
        other => panic!("{other:?}"),
    };
    let bare = with("");
    let bound = digest(&bare);
    for at in [
        "2026-12-23",
        "2026-12-23T14:05:12+09:00",
        "2026-12-23T05:05:12Z",
    ] {
        for written in [at.to_string(), format!("\"{at}\"")] {
            let keys = format!(
                "review_state: confirmed\nreviewed_at: {written}\nreviewed_digest: {bound}\n"
            );
            let folder = with(&keys);
            assert_eq!(digest(&folder), bound, "{written}");
            assert_eq!(folder.standing(slug), ReviewStanding::Current, "{written}");
            assert_eq!(
                folder.codes(slug, None),
                bare.codes(slug, None),
                "{written}"
            );
        }
    }
}

#[test]
fn what_is_not_mapped_is_read_from_the_file_as_it_stands() {
    let line = |areas: &str| {
        let body = format!("## Uncertainty\n- Not mapped yet: {areas}.\n");
        concept("project", UID[0], "", &body)
    };
    let folder = held(&[("shop.md", &line("3 of 9 areas, 12 of 40 abilities"))]);
    folder.write("shop.md", Some(&line("2 of 9 areas, 8 of 40 abilities")));
    let slugs = vec!["shop".to_string(), "gone".to_string()];
    let notes = match folder.ask(ValidationQuestion::NotMapped { slugs }) {
        Ok(ValidationAnswer::NotMapped { notes }) => notes,
        other => panic!("{other:?}"),
    };
    let areas = notes[0].areas.as_ref().unwrap();
    assert_eq!((areas.remaining, areas.abilities_uncovered), (2, 8));
    assert!(notes[0].read && !notes[1].read);
    assert!(notes[1].areas.is_none());
}

#[test]
fn a_question_names_no_more_notes_than_its_limit() {
    let folder = held(&[("a.md", "A note.\n")]);
    let named = |count| vec!["a".to_string(); count];
    for (count, refused) in [
        (NOTES_PER_QUESTION_MAX, None),
        (NOTES_PER_QUESTION_MAX + 1, Some(TOO_MANY_NOTES)),
    ] {
        let slugs = named(count);
        assert_eq!(
            folder.ask(ValidationQuestion::NoteDetails { slugs }).err(),
            refused
        );
        let slugs = named(count);
        assert_eq!(
            folder.ask(ValidationQuestion::NotMapped { slugs }).err(),
            refused
        );
    }
}

#[test]
fn a_concept_whose_file_is_gone_still_starts_where_it_said() {
    let note = concept("capability", UID[0], "path: src/pay.ts\n", "src/pay.ts:L2");
    let folder = held(&[("a.md", &note), ("b.md", "Names no code.\n")]);
    let starts = |slug| ask_code_entry(&folder.folder, slug).unwrap().answer();
    let path = "src/pay.ts".to_string();
    let range = CodeRange {
        start_line: 2,
        end_line: 2,
    };
    let cited = CodeEntry {
        path: path.clone(),
        ranges: vec![range],
        is_own: true,
    };
    assert_eq!((starts("a"), starts("b")), (Some(cited), None));
    folder.write("a.md", None);
    let uncited = CodeEntry {
        path,
        ranges: Vec::new(),
        is_own: true,
    };
    assert_eq!(starts("a"), Some(uncited));
    assert_eq!(
        ask_code_entry(&folder.folder, "c").unwrap_err(),
        NOTE_UNKNOWN
    );
}

fn entry(path: &str, body: &str) -> Option<(String, Vec<(u32, u32)>)> {
    let document = Document::from_text(&format!("---\n{path}\n---\n{body}"));
    let frontmatter: &Frontmatter = document.frontmatter();
    code_entry(frontmatter, &document.body()).map(|entry| {
        let ranges = entry.ranges.iter();
        let ranges = ranges.map(|range| (range.start_line, range.end_line));
        (entry.path, ranges.collect())
    })
}

#[test]
fn only_a_file_the_path_itself_names_is_the_documents_own() {
    for (path, body, own) in [
        ("path: ./src/a.ts", "", true),
        ("path: src/a.ts", "`src/a.ts:L1`", true),
        ("path: src/orders", "", true),
        ("path: src/orders", "`src/orders/a.ts:L1`", false),
        ("path: [src/a.ts]", "", false),
        ("title: A", "`src/a.ts:L1`", false),
    ] {
        let document = Document::from_text(&format!("---\n{path}\n---\n{body}"));
        let entry = code_entry(document.frontmatter(), &document.body()).unwrap();
        assert_eq!(entry.is_own, own, "{path} {body}");
    }
}

#[test]
fn a_concept_opens_in_the_file_it_starts_in() {
    let found = |path: &str, ranges: &[(u32, u32)]| Some((path.to_string(), ranges.to_vec()));
    for (path, body, expected) in [
        (
            "path: src/billing/invoice.ts",
            "Rounds per line (`src/billing/invoice.ts:L40-L52`); taxes in src/tax.ts:L3, and src/billing/invoice.ts:L7.",
            found("src/billing/invoice.ts", &[(40, 52), (7, 7)]),
        ),
        (
            "path: src/billing/",
            "See src/tax.ts:L1 and src/billing/invoice.ts:L4.",
            found("src/billing/invoice.ts", &[(4, 4)]),
        ),
        (
            "title: a",
            "src/a.ts:L2 then src/b.ts:L9",
            found("src/a.ts", &[(2, 2)]),
        ),
        ("path: src/a.ts", "No cite.", found("src/a.ts", &[])),
        (
            "path: .\\문서\\결제.ts",
            "\u{1106}\u{116e}\u{11ab}\u{1109}\u{1165}/\u{1100}\u{1167}\u{11af}\u{110c}\u{1166}.ts:L1",
            found("문서/결제.ts", &[(1, 1)]),
        ),
        ("title: a", "Turns a cart into an invoice.", None),
    ] {
        assert_eq!(entry(path, body), expected, "{path} {body}");
    }
}

/// Recorded from the reader this replaces, over the forms a body writes a cite in.
#[test]
fn a_cite_is_a_path_and_lines_however_the_prose_holds_it() {
    for (body, expected) in [
        (
            "See (app/[locale]/(shop)/page.tsx:L2-L9).",
            Some(("app/[locale]/(shop)/page.tsx", vec![(2, 9)])),
        ),
        ("[src/a.ts:L4", Some(("src/a.ts", vec![(4, 4)]))),
        ("./src/a.ts:L3 - L5", Some(("src/a.ts", vec![(3, 5)]))),
        ("a.ts:L12\u{2013}14", Some(("a.ts", vec![(12, 14)]))),
        ("a.ts:L9-L2 a.ts:L2-L9", Some(("a.ts", vec![(2, 9)]))),
        ("a.ts:L1:L2", Some(("a.ts:L1", vec![(2, 2)]))),
        ("a.ts:L1-L401", None),
        ("a.ts:L1-L400", Some(("a.ts", vec![(1, 400)]))),
        ("Note:L1 a.ts:L0 a.ts:Lx :L3 a.ts :L3", None),
    ] {
        let expected = expected.map(|(path, ranges)| (path.to_string(), ranges));
        assert_eq!(entry("title: a", body), expected, "{body}");
    }
}

/// A person fixes a head by its line, so the answer names the first line that was not read and why.
#[test]
fn the_first_line_of_a_head_that_was_not_read_is_named_with_its_fault() {
    let head = |lines: &str| format!("---\n{lines}\n---\n\nText.\n");
    for (lines, line, fault) in [
        (
            "kind: capability\ntitle: [Pay",
            3,
            HeadFault::BracketNeverCloses,
        ),
        (
            "title: {ko: Pay\nkind: capability",
            2,
            HeadFault::BraceNeverCloses,
        ),
        (
            "kind: domain\nrelates: [a, b",
            3,
            HeadFault::BracketNeverCloses,
        ),
        ("kind: domain\nrelates: a", 3, HeadFault::NotAList),
        ("kind: domain\ntitle: \"Pay", 3, HeadFault::QuoteNeverCloses),
        (
            "kind: domain\ntitle: \"Pay\" now",
            3,
            HeadFault::QuoteClosesEarly,
        ),
        ("kind: domain\nPay", 3, HeadFault::NoKeyValue),
        ("  - Pay\nkind: domain\nPay", 2, HeadFault::ItemWithoutKey),
    ] {
        let folder = held(&[("capabilities/pay.md", &head(lines))]);
        let found = folder.problems("capabilities/pay", None).unread_line;
        assert_eq!(found, Some(UnreadLine { line, fault }), "{lines}");
    }
    let unclosed = held(&[("pay.md", "---\nkind: domain\n\nText.\n")]);
    let found = unclosed.problems("pay", None).unread_line;
    assert_eq!(
        found,
        Some(UnreadLine {
            line: 1,
            fault: HeadFault::HeadNeverCloses
        })
    );
    for read in [
        "title: [WIP] Pay",
        "title: \"[Pay\"",
        "title: Pay [",
        "tags: [a, b]",
    ] {
        let folder = held(&[("pay.md", &head(read))]);
        assert_eq!(folder.problems("pay", None).unread_line, None, "{read}");
    }
}

/// The header is what to put right: a person asked for a definition would write one into a file
/// nothing can read.
#[test]
fn a_note_whose_header_cannot_be_read_leaves_no_gap() {
    let folder = held(&[
        (
            "capabilities/broken.md",
            "---\nkind: capability\ntitle: [unclosed\n---\n",
        ),
        (
            "capabilities/pay.md",
            "---\nkind: capability\ntitle: Pay\n---\n",
        ),
    ]);
    let Ok(ValidationAnswer::Gaps(gaps)) = folder.ask(ValidationQuestion::Gaps) else {
        panic!("the gaps are answered");
    };
    let pay_alone = PositionSet::of([false, true]);
    assert_eq!(
        (gaps.definition, gaps.domain),
        (pay_alone.clone(), pay_alone)
    );
}

#[test]
fn beside_a_question_stand_its_concepts_then_the_documents_tied_to_the_asking_one() {
    let note = |head: &str, body: &str| format!("---\n{head}\n---\n{body}");
    let review = note(
        "kind: capability\ntitle: Refund Review\ndisplay_ko: 환불 심사\ndomain: domains/support\ndependencies: [capabilities/refund, capabilities/silent]\nrelation_notes: { capabilities/refund: \"돈을 보내요.\" }",
        "# Refund Review\n",
    );
    let folder = held(&[
        ("capabilities/review.md", &review),
        (
            "capabilities/refund.md",
            &note(
                "kind: capability\ntitle: Refund\ndisplay_ko: 환불",
                "# Refund\n\n환불해요.\n",
            ),
        ),
        (
            "capabilities/silent.md",
            &note("kind: capability\ntitle: ID", "# ID\n"),
        ),
        (
            "capabilities/points.md",
            &note(
                "kind: capability\ntitle: Points\ndisplay_ko: 적립금\ndescription: 쌓여요.\ndomain: support",
                "# Points\n",
            ),
        ),
        (
            "capabilities/pickup.md",
            &note(
                "kind: capability\ntitle: Pickup\ndisplay_ko: 회수\ndepends_on: [review]\nrelation_notes: { review: \"도착하면 심사해요.\" }",
                "# Pickup\n",
            ),
        ),
        (
            "domains/support.md",
            &note(
                "kind: domain\ntitle: Support\ndisplay_ko: 고객지원",
                "# Support\n\nFirst.\n\nSecond.\n\n## More\n",
            ),
        ),
    ]);
    let asked = |text: &str| {
        let question = ValidationQuestion::Beside {
            slug: "capabilities/review".to_string(),
            text: text.to_string(),
            locale: "ko".to_string(),
        };
        match folder.ask(question) {
            Ok(ValidationAnswer::Beside { notes }) => notes,
            other => panic!("{other:?}"),
        }
    };
    let told: Vec<_> = asked("Valid 고객지원에서 환불 심사 뒤 적립금도 돌려주나요?")
        .into_iter()
        .map(|note| (note.name, note.tie, note.domain, note.text))
        .collect();
    let of = |name: &str, tie, domain: Option<&str>, text: &str| {
        (
            name.to_string(),
            tie,
            domain.map(str::to_string),
            text.to_string(),
        )
    };
    assert_eq!(
        told,
        [
            of("환불", BesideTie::Named, None, "환불해요."),
            of("적립금", BesideTie::Named, Some("고객지원"), "쌓여요."),
            of("고객지원", BesideTie::Domain, None, "Second."),
            of("회수", BesideTie::DependedOn, None, "도착하면 심사해요."),
        ]
    );
    assert_eq!(asked("").len(), 3);
}
