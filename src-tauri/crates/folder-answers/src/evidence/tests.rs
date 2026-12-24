use std::collections::{HashMap, HashSet};

use vault_validation::PathChange;

use super::{
    AROUND, CitingNotes, CodeFacts, CodeFolders, CodeSource, DocDatesQuestion, DocDatesReply,
    EvidenceReply, EvidenceRows, FILES_PER_QUESTION_MAX, FileConcept, FileConcepts, GitFacts,
    SourceChoice, cited_by, doc_dates,
};
use crate::tree_facts::tests::held;

const DOC: &str = "2026-09-10T00:00:00Z";
const OLDER: &str = "2026-09-01T00:00:00Z";
const NEWER: &str = "2026-09-12T00:00:00Z";
const NEWEST: &str = "2026-09-15T00:00:00Z";
const COMMIT: &str = "aaaa";

fn rows(files: &[(&str, &str)]) -> EvidenceRows {
    EvidenceRows::of(&held(files).0)
}

fn dated(at: Option<&str>) -> PathChange {
    PathChange {
        exists: true,
        is_dir: false,
        last_changed_at: at.map(ToString::to_string),
        last_commit: at.map(|_| COMMIT.to_string()),
        later_names: Vec::new(),
    }
}

fn gone() -> PathChange {
    PathChange {
        exists: false,
        ..dated(None)
    }
}

fn code(root: &str, connected: bool, cited: &[(&str, PathChange)]) -> CodeFacts {
    CodeFacts {
        source: CodeSource {
            root: root.to_string(),
            connected,
            reached: true,
            cited: false,
        },
        cited: cited
            .iter()
            .map(|(path, change)| ((*path).to_string(), change.clone()))
            .collect(),
        baselines: None,
    }
}

fn around() -> SourceChoice {
    SourceChoice::default()
}

/// Every note is dated [`DOC`]; `cited` says the rest.
fn git(rows: &EvidenceRows, cited: &[(&str, PathChange)]) -> GitFacts {
    GitFacts {
        documents: rows
            .documents()
            .map(|path| (path.to_string(), dated(Some(DOC))))
            .collect(),
        code: vec![code("/map", false, cited)],
        uncommitted: Some(HashSet::new()),
    }
}

const CITING: [(&str, &str); 7] = [
    (
        "capabilities/both.md",
        "---\nkind: capability\ntitle: Both\npath: src/moved.ts\nelements: [src/late.ts, src/gone.ts]\n---\n",
    ),
    (
        "capabilities/folder.md",
        "---\nkind: capability\ntitle: Folder\npath: src/folder\n---\n",
    ),
    (
        "capabilities/plain.md",
        "---\nkind: capability\ntitle: Plain\n---\n",
    ),
    (
        "capabilities/still.md",
        "---\nkind: capability\ntitle: Still\nslug: stillness\npath: ' src/still.ts '\n---\n",
    ),
    (
        "elements/gone.md",
        "---\nkind: element\ntitle: Gone\npath: src/gone.ts\n---\n",
    ),
    (
        "elements/late.md",
        "---\nkind: element\ntitle: Late\npath: src/late.ts\n---\n",
    ),
    (
        "project.md",
        "---\nkind: project\ntitle: Shop\npath: src/moved.ts\ndependencies: [elements/unwritten]\n---\n",
    ),
];

fn citing_history(rows: &EvidenceRows) -> GitFacts {
    let folder = PathChange {
        is_dir: true,
        ..dated(Some(NEWEST))
    };
    git(
        rows,
        &[
            ("src/moved.ts", dated(Some(NEWER))),
            ("src/late.ts", dated(Some(NEWEST))),
            ("src/still.ts", dated(Some(OLDER))),
            ("src/folder", folder),
            ("src/gone.ts", gone()),
        ],
    )
}

fn slug_at(rows: &EvidenceRows, at: u32) -> &str {
    &rows.concepts[at as usize].source
}

#[test]
fn a_concept_is_current_changed_or_in_neither_list() {
    let rows = rows(&CITING);
    let git = citing_history(&rows);
    let EvidenceReply::Measured {
        current, changed, ..
    } = CitingNotes::of_concepts(&rows, &around()).states(&git, &[HashSet::new()])
    else {
        panic!("a measured answer");
    };
    let names = |positions: Vec<u32>| -> Vec<&str> {
        positions.into_iter().map(|at| slug_at(&rows, at)).collect()
    };
    assert_eq!(names(current), ["capabilities/still"]);
    assert_eq!(
        names(changed.iter().map(|changed| changed.concept).collect()),
        [
            "capabilities/both",
            "elements/gone",
            "elements/late",
            "project"
        ]
    );
    // A folder that moved, a note that cites nothing and a concept without a note are in neither.
    let both = &changed[0];
    assert_eq!(
        (both.path.as_str(), both.gone, both.first_path.as_deref()),
        ("src/gone.ts", true, Some("src/moved.ts")),
        "a missing file comes before the moved ones cited beside it"
    );
    assert_eq!(both.changed_at.as_deref(), Some(NEWEST));
    assert_eq!(both.document_changed_at.as_deref(), Some(DOC));
    assert_eq!(both.commit, None);
    let late = &changed[2];
    assert_eq!((late.path.as_str(), late.gone), ("src/late.ts", false));
    assert_eq!(late.commit.as_deref(), Some(COMMIT));
    let gone = &changed[1];
    assert_eq!((gone.path.as_str(), gone.gone), ("src/gone.ts", true));
    assert_eq!(
        (gone.changed_at.as_deref(), gone.commit.as_deref()),
        (None, None)
    );
}

#[test]
fn a_gone_file_is_dated_by_the_commit_that_deleted_it() {
    let rows = rows(&CITING);
    let mut git = citing_history(&rows);
    let deleted = PathChange {
        exists: false,
        ..dated(Some(NEWEST))
    };
    git.code[0].cited.insert("src/gone.ts".to_string(), deleted);
    let EvidenceReply::Measured { changed, .. } =
        CitingNotes::of_concepts(&rows, &around()).states(&git, &[HashSet::new()])
    else {
        panic!("a measured answer");
    };
    let gone = changed
        .iter()
        .find(|changed| changed.gone)
        .expect("a concept whose file is gone");
    assert_eq!(gone.changed_at.as_deref(), Some(NEWEST));
}

#[test]
fn a_file_that_changed_in_comments_alone_leaves_its_concept_current() {
    let rows = rows(&CITING);
    let git = citing_history(&rows);
    let citing = CitingNotes::of_concepts(&rows, &around());
    let moved = citing.moved_pairs(&git);
    let pair = |path: &str| (COMMIT.to_string(), path.to_string());
    assert_eq!(moved, [[pair("src/late.ts"), pair("src/moved.ts")]]);
    let EvidenceReply::Measured { current, .. } =
        citing.states(&git, &[HashSet::from([pair("src/late.ts")])])
    else {
        panic!("a measured answer");
    };
    assert!(
        current
            .iter()
            .any(|&at| slug_at(&rows, at) == "elements/late")
    );
}

#[test]
fn a_recheck_takes_stale_notes_and_neither_projects_nor_notes_whose_code_is_gone() {
    let rows = rows(&CITING);
    let git = citing_history(&rows);
    let EvidenceReply::StaleNotes { notes } =
        CitingNotes::of_rechecked(&rows, &around()).stale_notes(&git, &[HashSet::new()])
    else {
        panic!("stale notes");
    };
    let [late] = &notes[..] else {
        panic!("one stale note: {notes:?}");
    };
    assert_eq!(
        (late.slug.as_str(), late.path.as_str(), late.commit.as_str()),
        ("elements/late", "elements/late.md", COMMIT)
    );
    assert_eq!(late.changed_at, DOC);
    assert_eq!(late.moved[0].path, "src/late.ts");
    assert_eq!(late.moved[0].commit.as_deref(), Some(COMMIT));
}

#[test]
fn an_element_entry_that_is_a_path_is_cited_code_as_validate_vault_reads_it() {
    let rows = rows(&[(
        "capabilities/pay.md",
        "---\nkind: capability\ntitle: Pay\nelements: [src/pay/card.ts, elements/unwritten]\n---\n",
    )]);
    assert_eq!(
        CitingNotes::of_concepts(&rows, &around()).cited_paths(AROUND),
        ["src/pay/card.ts"]
    );
}

/// Two projects cite one relative path, and only one has its own code folder.
#[test]
fn each_note_is_judged_by_the_files_of_its_own_project_s_code_folder() {
    let capability = "---\nkind: capability\ntitle: C\npath: src/a.ts\n---\n";
    let rows = rows(&[
        ("capabilities/loose.md", capability),
        ("capabilities/near.md", capability),
        ("capabilities/shop.md", capability),
        (
            "near.md",
            "---\nkind: project\ntitle: Near\ncontains: [capabilities/near]\n---\n",
        ),
        (
            "shop.md",
            "---\nkind: project\ntitle: Shop\ncontains: [capabilities/shop]\n---\n",
        ),
    ]);
    let choice = SourceChoice::new(HashMap::from([("shop".to_string(), 1)]), AROUND);
    let citing = CitingNotes::of_concepts(&rows, &choice);
    let facts = GitFacts {
        code: vec![
            code("/map", false, &[("src/a.ts", gone())]),
            code("/shop", true, &[("src/a.ts", dated(Some(OLDER)))]),
        ],
        ..git(&rows, &[])
    };
    let EvidenceReply::Measured {
        current, changed, ..
    } = citing.states(&facts, &[])
    else {
        panic!("a measured answer");
    };
    let slugs =
        |at: Vec<u32>| -> Vec<&str> { at.into_iter().map(|at| slug_at(&rows, at)).collect() };
    assert_eq!(slugs(current), ["capabilities/shop"]);
    assert!(
        changed
            .iter()
            .all(|changed| changed.gone && changed.source == 0)
    );
    assert_eq!(
        slugs(changed.iter().map(|changed| changed.concept).collect()),
        ["capabilities/loose", "capabilities/near"]
    );
}

#[test]
fn a_concept_no_project_lists_yet_is_looked_for_in_the_only_project_s_folder() {
    let files = [
        (
            "capabilities/new.md",
            "---\nkind: capability\ntitle: New\npath: src/a.ts\n---\n",
        ),
        ("shop.md", "---\nkind: project\ntitle: Shop\n---\n"),
    ];
    let choice = SourceChoice::new(HashMap::from([("shop".to_string(), 1)]), AROUND);
    assert_eq!(
        CitingNotes::of_concepts(&rows(&files), &choice).cited_paths(1),
        ["src/a.ts"]
    );
}

fn concepts_by_path(
    files: &[(&str, &str)],
    paths: &[&str],
    project: Option<&str>,
) -> Vec<Vec<String>> {
    let rows = rows(files);
    let paths: Vec<String> = paths.iter().map(ToString::to_string).collect();
    let EvidenceReply::CitedBy { capabilities } = cited_by(&rows, &[], &paths, project) else {
        panic!("capabilities");
    };
    capabilities
        .into_iter()
        .map(|found| {
            let slug = |at: u32| rows.notes[at as usize].slug.to_string();
            found.into_iter().map(slug).collect()
        })
        .collect()
}

#[test]
fn a_changed_file_belongs_to_every_capability_that_cites_it_or_its_folder() {
    let files = [
        (
            "capabilities/browse.md",
            "---\nkind: capability\ntitle: Browse\npath: ./src/shared/\n---\n",
        ),
        (
            "capabilities/search.md",
            "---\nkind: capability\ntitle: Search\npath: src/search.ts\nelements: [elements/query]\n---\n",
        ),
        (
            "elements/query.md",
            "---\nkind: element\ntitle: Query\npath: src/shared/query.ts\n---\n",
        ),
    ];
    let found = concepts_by_path(
        &files,
        &[
            "src/search.ts",
            "src/shared/query.ts",
            "src/sharedly/no.ts",
            "\u{d55c}\u{ae00}/a.ts",
        ],
        None,
    );
    let (browse, search) = ("capabilities/browse", "capabilities/search");
    assert_eq!(found, [vec![search], vec![search, browse], vec![], vec![]]);
}

#[test]
fn a_project_s_changes_are_those_of_the_capabilities_its_note_names() {
    let capability = |domain: &str| {
        format!("---\nkind: capability\ntitle: C\ndomain: {domain}\npath: shared.ts\n---\n")
    };
    let (one, two) = (capability("domains/one"), capability("domains/two"));
    let domain = "---\nkind: domain\ntitle: One\n---\n";
    for project in [
        "domains: [domains/one]",
        "contains: [domains/one]",
        "capabilities: [capabilities/one]",
    ] {
        let project = format!("---\nkind: project\ntitle: P\n{project}\n---\n");
        let files = [
            ("capabilities/one.md", one.as_str()),
            ("capabilities/two.md", two.as_str()),
            ("domains/one.md", domain),
            ("shop.md", project.as_str()),
        ];
        assert_eq!(
            concepts_by_path(&files, &["shared.ts"], Some("shop")),
            [["capabilities/one"]],
            "{project}"
        );
    }
}

const DAY_MS: i64 = 86_400_000;
/// 2026-09-20T00:00:00Z.
const NOW: i64 = 1_789_862_400_000;

fn days_ago(days: i64) -> String {
    let day = 20 - days;
    format!("2026-09-{day:02}T00:00:00Z")
}

/// Four elements changed `ages` days ago by their commits, one document and a vault readme today.
fn aged(ages: &[i64]) -> (EvidenceRows, GitFacts) {
    let files: Vec<(String, &str)> = (0..ages.len())
        .map(|at| {
            (
                format!("elements/e{at}.md"),
                "---\nkind: element\ntitle: E\n---\n",
            )
        })
        .chain([
            (
                "note.md".to_string(),
                "---\nkind: document\ntitle: N\n---\n",
            ),
            (
                "readme.md".to_string(),
                "---\nkind: vault-readme\ntitle: R\n---\n",
            ),
        ])
        .collect();
    let files: Vec<(&str, &str)> = files
        .iter()
        .map(|(path, text)| (path.as_str(), *text))
        .collect();
    let rows = rows(&files);
    let documents: HashMap<String, PathChange> = ages
        .iter()
        .enumerate()
        .map(|(at, age)| (format!("elements/e{at}.md"), dated(Some(&days_ago(*age)))))
        .chain([("note.md".to_string(), dated(Some(&days_ago(0))))])
        .collect();
    let facts = GitFacts {
        documents,
        uncommitted: Some(HashSet::new()),
        ..GitFacts::default()
    };
    (rows, facts)
}

fn recent(ages: &[i64], days: Option<u32>) -> (u32, Vec<u32>) {
    let (rows, facts) = aged(ages);
    let question = DocDatesQuestion::Recent { now_ms: NOW, days };
    let DocDatesReply::Recent {
        window_days,
        concepts,
    } = doc_dates(&rows, Some(&facts), &question)
    else {
        panic!("recent concepts");
    };
    let ages = concepts.iter().map(|recent| recent.ago_days).collect();
    (window_days, ages)
}

#[test]
fn the_recent_window_narrows_until_at_most_half_the_listed_concepts_pass() {
    assert_eq!(recent(&[7, 8, 9, 10], None), (7, vec![7]));
    assert_eq!(recent(&[5, 6, 2, 10], None), (3, vec![2]));
    assert_eq!(recent(&[2, 2, 2, 0], None), (1, vec![0]));
    assert_eq!(recent(&[0, 1, 0, 1], None), (1, vec![0, 0, 1, 1]));
    // A narrower window that holds nothing does not replace one that holds something.
    assert_eq!(recent(&[5, 6, 5, 6], None), (7, vec![5, 5, 6, 6]));
    assert_eq!(recent(&[5, 6, 2, 10], Some(7)), (7, vec![2, 5, 6]));
    assert_eq!(recent(&[], None), (7, vec![]));
}

#[test]
fn a_date_up_to_a_day_ahead_of_the_reader_s_clock_is_today_and_a_later_one_is_no_date() {
    let at = |day: i64| DocDatesQuestion::Recent {
        now_ms: NOW - day * DAY_MS,
        days: Some(7),
    };
    let (rows, facts) = aged(&[0]);
    let count = |question| match doc_dates(&rows, Some(&facts), &question) {
        DocDatesReply::Recent { concepts, .. } => concepts.len(),
        _ => panic!("recent concepts"),
    };
    assert_eq!((count(at(1)), count(at(2))), (1, 0));
}

fn recent_notes(rows: &EvidenceRows, git: Option<&GitFacts>, now_ms: i64) -> String {
    let question = DocDatesQuestion::RecentNotes { now_ms };
    let DocDatesReply::RecentNotes { notes } = doc_dates(rows, git, &question) else {
        panic!("recent notes");
    };
    let names: Vec<&str> = notes
        .iter()
        .map(|note| &*rows.notes[*note as usize].slug)
        .collect();
    names.join(" ")
}

#[test]
fn the_recent_notes_are_those_changed_within_a_week_the_newest_first() {
    let (rows, mut facts) = aged(&[7, 0, 8, 2]);
    facts
        .documents
        .insert("readme.md".to_string(), dated(Some(&days_ago(5))));
    assert_eq!(
        recent_notes(&rows, Some(&facts), NOW),
        "elements/e1 note elements/e3 readme elements/e0"
    );
}

#[test]
fn without_git_a_recent_note_is_one_whose_file_was_written_within_a_week() {
    let (rows, _) = aged(&[0, 0]);
    // The files are written a millisecond apart, from 1.
    let by_file = |now_ms| recent_notes(&rows, None, now_ms);
    assert_eq!(
        by_file(7 * DAY_MS + 1),
        "readme note elements/e1 elements/e0"
    );
    assert_eq!(by_file(7 * DAY_MS + 3), "readme note");
    assert_eq!(by_file(3 - DAY_MS), "note elements/e1 elements/e0");
}

#[test]
fn a_note_is_dated_by_its_last_commit_unless_it_changed_since_or_git_is_not_there() {
    let files = [
        (
            "capabilities/a.md",
            "---\nkind: capability\ntitle: A\n---\n",
        ),
        (
            "capabilities/b.md",
            "---\nkind: capability\ntitle: B\n---\n",
        ),
        (
            "capabilities/c.md",
            "---\nkind: capability\ntitle: C\n---\n",
        ),
        ("plain.md", "# No kind\n"),
    ];
    let rows = rows(&files);
    assert_eq!(rows.documents().count(), 4);
    let mut facts = git(&rows, &[]);
    facts
        .documents
        .insert("capabilities/c.md".to_string(), dated(None));
    facts.uncommitted = Some(HashSet::from(["capabilities/b.md".to_string()]));
    let dates = |git: Option<&GitFacts>| match doc_dates(&rows, git, &DocDatesQuestion::Dates) {
        DocDatesReply::Dates { commits } => commits,
        _ => panic!("dates"),
    };
    let commits = dates(Some(&facts));
    assert_eq!(commits.len(), 1);
    assert_eq!(
        (commits[0].committed_at.as_str(), &commits[0].notes[..]),
        (DOC, &[0, 3][..])
    );
    assert!(dates(None).is_empty());
    facts.uncommitted = None;
    assert!(dates(Some(&facts)).is_empty());
}

const SHOP: [(&str, &str); 6] = [
    (
        "capabilities/refund.md",
        "---\nkind: capability\ntitle: Refund\npath: src/features/refund/refund.ts\n---\n",
    ),
    (
        "capabilities/wiki.md",
        "---\nkind: capability\ntitle: Wiki\npath: ./src/views/wiki/\n---\n",
    ),
    (
        "elements/wiki-page.md",
        "---\nkind: element\ntitle: Page\npath: src/views/wiki/ui/Page.tsx\n---\n",
    ),
    (
        "elements/sku.md",
        "---\nkind: element\ntitle: Sku\npath: src/entities/sku.ts\n---\n",
    ),
    (
        "elements/stock.md",
        "---\nkind: element\ntitle: Stock\npath: src/entities/stock.ts\n---\n",
    ),
    (
        "elements/card.md",
        "---\nkind: element\ntitle: Card\npath: src/pay/kit/\u{ce74}\u{b4dc}.ts\n---\n",
    ),
];

/// `id fit` for each path, or an empty text; the code is in `/work/shop` and its worktree `/trees/a`.
fn holders(files: &[(&str, &str)], paths: &[&str], from: Option<&str>) -> Vec<String> {
    let mut folders = CodeFolders::default();
    folders.add("/work/shop", AROUND);
    folders.add("/trees/a", AROUND);
    folders.set_ontology("/work/shop/docs/map");
    answered(
        &FileConcepts::of(&rows(files), &around()),
        &folders,
        paths,
        from,
    )
}

fn answered(
    concepts: &FileConcepts,
    folders: &CodeFolders,
    paths: &[&str],
    from: Option<&str>,
) -> Vec<String> {
    let paths: Vec<String> = paths.iter().map(ToString::to_string).collect();
    let EvidenceReply::ConceptsOf { concepts } = concepts.answer(folders, &paths, from) else {
        panic!("concepts");
    };
    let told = |found: Option<FileConcept>| {
        found.map_or_else(String::new, |found| {
            format!("{} {:?}", found.concept, found.fit)
        })
    };
    concepts.into_iter().map(told).collect()
}

#[test]
fn a_file_is_held_by_the_concept_whose_path_is_it_or_the_deepest_folder_over_it() {
    let paths = [
        "src/features/refund/refund.ts",
        "src/views/wiki/model/links.ts",
        "src/views/wiki/ui/Page.tsx",
        "src/views/wiki",
        "src/views/wikipedia/a.ts",
    ];
    assert_eq!(
        holders(&SHOP, &paths, None),
        [
            "capability:refund Exact",
            "capability:wiki Exact",
            "element:wiki-page Exact",
            "capability:wiki Exact",
            "",
        ]
    );
}

#[test]
fn a_file_in_a_concept_s_module_is_a_likeness() {
    let paths = [
        "src/features/refund/refund.test.ts",
        "src/features/refund/ui/form/Row.tsx",
        "src/features/other/a.ts",
        "src/entities/sku.test.ts",
        "src/entities/order.ts",
        "src/entities/order/a.ts",
        "README.md",
    ];
    let refund = "capability:refund Near";
    assert_eq!(
        holders(&SHOP, &paths, None),
        [refund, refund, "", "element:sku Near", "", "", ""]
    );
}

/// The code its concepts name, then each file asked about and the concept it is near, if any.
type YoungMap<'a> = (&'a [&'a str], &'a [(&'a str, &'a str)]);

/// Files that share no meaning with the concepts of a map that has only begun.
#[test]
fn a_young_map_gives_no_file_to_a_concept_that_only_happens_to_be_near() {
    let pay = "src/main/java/com/shop/pay/Pay.java";
    let card = ("src/main/java/com/shop/pay/Card.java", "pay");
    let user = ("src/main/java/com/shop/user/User.java", "");
    let login = "packages/api/auth/login.ts";
    let maps: [YoungMap; 13] = [
        (&[pay], &[card, user]),
        (&[pay, "pom.xml"], &[card, user, ("build.gradle", "")]),
        (&[pay, ".github/workflows/ci.yml"], &[card, user]),
        (
            &[pay, "src/main/resources/application.yml"],
            &[card, user, ("src/main/java/org/Other.java", "")],
        ),
        // Named after the whole program: it is one file of it, not every package below it.
        (&["src/main/java/com/shop/ShopApp.java", "pom.xml"], &[user]),
        (
            &["apps/api/src/auth/login.ts", "apps/web/src/home/Home.tsx"],
            &[
                ("apps/api/src/billing/invoice.ts", ""),
                ("apps/api/package.json", ""),
                ("apps/web/src/cart/Cart.tsx", ""),
                ("apps/web/src/home/Row.tsx", "home"),
            ],
        ),
        (
            &["src/auth/login.ts", "scripts/deploy.sh"],
            &[("src/billing/invoice.ts", ""), ("scripts/seed.sh", "")],
        ),
        (
            &[login, ".github/workflows/ci.yml"],
            &[("packages/api/billing/invoice.ts", "")],
        ),
        (
            &[login, "packages/web/home/Home.tsx", "pom.xml"],
            &[("packages/api/billing/invoice.ts", "")],
        ),
        (
            &["src/components/Button.tsx", "src/api/client.ts"],
            &[
                ("src/components/Modal.tsx", ""),
                ("src/components/chart/Axis.tsx", ""),
                ("src/components/Button.test.tsx", "button"),
                ("src/api/retry.ts", ""),
            ],
        ),
        (
            &["one/src/pay/pay.ts", "two/src/ship/ship.ts"],
            &[
                ("one/src/user/user.ts", ""),
                ("one/index.ts", ""),
                ("two/src/ship/rate.ts", "ship"),
            ],
        ),
        (
            &["src/main/kotlin/Main.kt", "src/test/kotlin/PayTest.kt"],
            &[("src/main/kotlin/user/User.kt", "")],
        ),
        (&["main.ts"], &[("other.ts", ""), ("src/a.ts", "")]),
    ];
    for (code, asked) in maps {
        let notes: Vec<(String, String)> = code
            .iter()
            .map(|path| {
                let name = path.rsplit('/').next().unwrap().split('.').next().unwrap();
                let note = format!("---\nkind: capability\ntitle: T\npath: {path}\n---\n");
                (format!("capabilities/{}.md", name.to_lowercase()), note)
            })
            .collect();
        let files: Vec<(&str, &str)> = notes.iter().map(|(at, note)| (&**at, &**note)).collect();
        let paths: Vec<&str> = asked.iter().map(|(path, _)| *path).collect();
        let expected: Vec<String> = asked
            .iter()
            .map(|(_, held)| match *held {
                "" => String::new(),
                held => format!("capability:{held} Near"),
            })
            .collect();
        assert_eq!(
            holders(&files, &paths, None),
            expected,
            "{code:?}: {paths:?}"
        );
    }
}

/// One domain over two files says something of the files beside them, and nothing of a whole program.
#[test]
fn a_domain_does_not_answer_for_a_program_of_which_two_files_are_known() {
    let note = |path: &str| {
        format!("---\nkind: capability\ntitle: T\ndomain: domains/order\npath: {path}\n---\n")
    };
    let (pay, cart) = (note("com/shop/Pay.java"), note("com/shop/Cart.java"));
    let build = "---\nkind: element\ntitle: B\npath: build/pom.xml\n---\n";
    let files = [
        ("domains/order.md", "---\nkind: domain\ntitle: O\n---\n"),
        ("capabilities/a.md", &*pay),
        ("capabilities/b.md", &*cart),
        ("elements/build.md", build),
    ];
    let asked = ["com/shop/user/User.java", "com/shop/Mail.java"];
    assert_eq!(holders(&files, &asked, None), ["", ""]);
}

/// Two screens of one domain, one with its parts named, beside a feature of another.
const SCREENS: [(&str, &str); 8] = [
    ("domains/desk.md", "---\nkind: domain\ntitle: Desk\n---\n"),
    ("domains/till.md", "---\nkind: domain\ntitle: Till\n---\n"),
    (
        "capabilities/library.md",
        "---\nkind: capability\ntitle: L\ndomain: domains/desk\npath: src/views/library/ui/Page.tsx\n---\n",
    ),
    (
        "elements/gate.md",
        "---\nkind: element\ntitle: G\ndomain: domains/desk\npath: src/views/map/model/layout/gate.ts\n---\n",
    ),
    (
        "elements/scope.md",
        "---\nkind: element\ntitle: S\ndomain: domains/till\npath: src/features/chat/permissions/scope.ts\n---\n",
    ),
    (
        "elements/policy.md",
        "---\nkind: element\ntitle: P\ndomain: domains/till\npath: src/features/chat/permissions/policy.ts\n---\n",
    ),
    (
        "elements/turn.md",
        "---\nkind: element\ntitle: U\ndomain: domains/till\npath: src/features/chat/turns/turn.ts\n---\n",
    ),
    (
        "elements/clock.md",
        "---\nkind: element\ntitle: C\ndomain: domains/desk\npath: src/features/clock/kit/clock.ts\n---\n",
    ),
];

#[test]
fn the_only_concept_with_code_in_a_module_stands_for_its_other_folders_and_an_element_does_not() {
    let paths = [
        "src/views/library/model/rows.ts",
        "src/views/map/model/layout/plan.ts",
        "src/views/map/model/board.ts",
        "src/views/other/a.ts",
    ];
    assert_eq!(
        holders(&SCREENS, &paths, None),
        ["capability:library Near", "", "", ""]
    );
}

#[test]
fn concepts_whose_files_tie_in_one_folder_answer_with_their_one_domain() {
    let paths = [
        "src/features/chat/permissions/shell.ts",
        "src/features/chat/permissions/rules/a.ts",
        // A folder of screens or features: all of one domain here is chance, not meaning.
        "src/features/chat/a.ts",
        "src/views/settings/a.ts",
    ];
    let till = "domain:till Near";
    assert_eq!(holders(&SCREENS, &paths, None), [till, "", "", ""]);
}

#[test]
fn a_concept_s_own_note_is_a_fact_wherever_the_ontology_folder_lies() {
    let refund = "capability:refund Exact";
    for (path, from) in [
        ("/work/shop/docs/map/capabilities/refund.md", None),
        ("/trees/a/docs/map/capabilities/refund.md", None),
        ("/work/shop/Docs/Map/Capabilities/Refund.md", None),
        ("docs/map/capabilities/refund.md", None),
        ("capabilities/refund.md", Some("/work/shop/docs/map")),
    ] {
        assert_eq!(holders(&SHOP, &[path], from), [refund], "{path}");
    }
    let others = [
        "docs/map/capabilities/new.md",
        "docs/maps/capabilities/refund.md",
        "docs/map",
        "capabilities/refund.md",
    ];
    assert_eq!(holders(&SHOP, &others, None), [""; 4]);

    // The ontology folder is the code folder, and a map that names no code at all.
    let mut folders = CodeFolders::default();
    folders.add("/map", AROUND);
    folders.set_ontology("/map");
    let bare = [("domains/pay.md", "---\nkind: domain\ntitle: Pay\n---\n")];
    let concepts = FileConcepts::of(&rows(&bare), &around());
    let paths = ["/map/domains/pay.md", "domains/pay.md", "/map/src/a.ts"];
    let pay = "domain:pay Exact";
    assert_eq!(answered(&concepts, &folders, &paths, None), [pay, pay, ""]);
}

#[test]
fn two_concepts_with_one_path_leave_it_without_an_answer() {
    let note = |title: &str| {
        format!("---\nkind: capability\ntitle: {title}\npath: src/pay/kit/a.ts\n---\n")
    };
    let (one, two) = (note("One"), note("Two"));
    let files = [
        ("capabilities/one.md", &*one),
        ("capabilities/two.md", &*two),
    ];
    let found = holders(&files, &["src/pay/kit/a.ts", "src/pay/kit/b.ts"], None);
    assert_eq!(found, ["", ""]);
}

#[test]
fn a_path_is_found_however_the_agent_spells_it() {
    let refund = "capability:refund Exact";
    for (path, from) in [
        ("/work/shop/src/features/refund/refund.ts", None),
        ("/work/shop//src/./features/cart/../refund/refund.ts", None),
        ("/trees/a/src/features/refund/refund.ts", None),
        ("/Work/Shop/SRC/Features/refund/Refund.ts", None),
        ("./src/features/refund/refund.ts", None),
        ("src\\features\\refund\\refund.ts", None),
        ("src/features/refund/refund.ts", Some("/trees/a")),
        (
            "../../src/features/refund/refund.ts",
            Some("/work/shop/docs/map"),
        ),
        ("refund.ts", Some("/trees/a/src/features/refund/")),
    ] {
        assert_eq!(holders(&SHOP, &[path], from), [refund], "{path}");
    }
    let (composed, decomposed) = (
        "src/pay/kit/\u{ce74}\u{b4dc}.ts",
        "src/pay/kit/\u{110f}\u{1161}\u{1103}\u{1173}.ts",
    );
    assert_eq!(
        holders(&SHOP, &[composed, decomposed], None),
        ["element:card Exact", "element:card Exact"]
    );
}

#[test]
fn a_path_outside_every_code_folder_has_no_answer() {
    let refund = "src/features/refund/refund.ts";
    let deep = format!("src/features/refund/{}a.ts", "a/".repeat(64));
    let long = format!("src/features/refund/refund{}.ts", "a".repeat(1024));
    let paths = [
        &*format!("{}{refund}", "a/../".repeat(200)),
        "/elsewhere/src/features/refund/refund.ts",
        "/work/shopping/src/features/refund/refund.ts",
        "/work/shop/../src/features/refund/refund.ts",
        "/work/shop",
        "/",
        "../src/features/refund/refund.ts",
        "..",
        "",
        "src/features/refund/refund.ts\0",
        &deep,
        &long,
    ];
    assert_eq!(holders(&SHOP, &paths, None), [""; 12]);
    let away = ["../../src/features/refund/refund.ts", "refund.ts"];
    assert_eq!(holders(&SHOP, &away, Some("/elsewhere")), ["", ""]);
}

#[test]
fn a_folder_goes_to_the_source_it_was_given_last_and_a_notes_folder_with_it() {
    let mut folders = CodeFolders::default();
    folders.add("/work/shop", AROUND);
    folders.add("/trees/a", 1);
    folders.set_ontology("/work/shop/docs/map");
    let concepts = FileConcepts::of(&rows(&SHOP), &around());
    let asked = ["/trees/a/src/features/refund/refund.ts"];
    assert_eq!(answered(&concepts, &folders, &asked, None), [""]);
    assert_eq!(folders.source_of("/trees/a"), Some(1));
    folders.add("/Trees/A", AROUND);
    let refund = "capability:refund Exact";
    assert_eq!(answered(&concepts, &folders, &asked, None), [refund]);
    assert_eq!(folders.source_of("/trees/a"), Some(AROUND));
}

#[test]
fn a_file_differing_from_another_only_in_letter_case_is_the_one_spelled_so() {
    let note = |path: &str| format!("---\nkind: element\ntitle: T\npath: {path}\n---\n");
    let (low, high) = (note("src/a/kit/box.ts"), note("src/a/kit/Box.ts"));
    let files = [("elements/low.md", &*low), ("elements/high.md", &*high)];
    let asked = ["src/a/kit/box.ts", "src/a/kit/Box.ts", "src/a/kit/BOX.ts"];
    assert_eq!(
        holders(&files, &asked, None),
        ["element:low Exact", "element:high Exact", ""]
    );
}

#[test]
fn a_connected_code_folder_answers_for_the_concepts_of_its_project_alone() {
    let note = |project: &str| {
        format!(
            "---\nkind: project\ntitle: {project}\ncapabilities: [capabilities/{project}]\n---\n"
        )
    };
    let (one, two) = (note("one"), note("two"));
    let pay = "---\nkind: capability\ntitle: Pay\npath: src/pay/a/pay.ts\n---\n";
    let files = [
        ("projects/one.md", &*one),
        ("projects/two.md", &*two),
        ("capabilities/one.md", pay),
        ("capabilities/two.md", pay),
    ];
    let choice = SourceChoice::new(HashMap::from([("two".to_string(), 1)]), AROUND);
    let concepts = FileConcepts::of(&rows(&files), &choice);
    let mut folders = CodeFolders::default();
    folders.add("/map", AROUND);
    folders.add("/map/vendor/two", 1);
    let paths = [
        "/map/src/pay/a/pay.ts",
        "/map/vendor/two/src/pay/a/pay.ts",
        "src/pay/a/pay.ts",
    ];
    assert_eq!(
        answered(&concepts, &folders, &paths, None),
        ["capability:one Exact", "capability:two Exact", ""]
    );
}

#[test]
fn files_past_the_most_a_question_may_name_are_left_without_an_answer() {
    let paths = vec!["src/features/refund/refund.ts"; FILES_PER_QUESTION_MAX + 1];
    let found = holders(&SHOP, &paths, None);
    assert_eq!(found.len(), FILES_PER_QUESTION_MAX + 1);
    assert_eq!(found.iter().filter(|held| held.is_empty()).count(), 1);
    assert_eq!(found.last().map(String::as_str), Some(""));
}

#[test]
fn a_file_is_cited_by_every_concept_of_any_kind_whose_path_it_is() {
    let note =
        |kind: &str, path: &str| format!("---\nkind: {kind}\ntitle: {kind}\npath: {path}\n---\n");
    let (domain, capability, element) = (
        note("domain", "src/pay"),
        note("capability", "src/pay/kit/a.ts"),
        note("element", "src/pay/kit/a.ts"),
    );
    let files = [
        ("domains/pay.md", &*domain),
        ("capabilities/pay.md", &*capability),
        ("elements/kit.md", &*element),
    ];
    let mut folders = CodeFolders::default();
    folders.add("/work/shop", AROUND);
    let paths = [
        "/work/shop/src/pay/kit/a.ts",
        "/work/shop/src/pay/kit/b.ts",
        "/work/shop/src/cart.ts",
        "/elsewhere/src/pay/kit/a.ts",
        "src/pay/kit/a.ts",
    ]
    .map(String::from);
    let reply = FileConcepts::of(&rows(&files), &around()).citing(&folders, &[], &paths);
    let EvidenceReply::ConceptsCiting { mut concepts } = reply else {
        panic!("concepts");
    };
    for ids in &mut concepts {
        ids.sort_unstable();
    }
    let uncited: [&str; 0] = [];
    assert_eq!(concepts[0], ["capability:pay", "element:kit"]);
    assert_eq!(concepts[1], ["domain:pay"], "the folder over it");
    assert_eq!(concepts[2..], [uncited, uncited, uncited]);
}

#[test]
fn a_change_of_a_shared_element_calls_on_the_element_and_not_on_each_concept_that_uses_it() {
    let rows = rows(&[
        (
            "capabilities/pay.md",
            "---\nkind: capability\ntitle: Pay\npath: src/pay.ts\nelements: [elements/store]\n---\n",
        ),
        (
            "capabilities/refund.md",
            "---\nkind: capability\ntitle: Refund\nelements: [elements/store]\n---\n",
        ),
        (
            "elements/store.md",
            "---\nkind: element\ntitle: Store\npath: src/store.ts\n---\n",
        ),
    ]);
    let git = git(
        &rows,
        &[
            ("src/pay.ts", dated(Some(OLDER))),
            ("src/store.ts", dated(Some(NEWER))),
        ],
    );
    let EvidenceReply::Measured {
        current, changed, ..
    } = CitingNotes::of_concepts(&rows, &around()).states(&git, &[HashSet::new()])
    else {
        panic!("a measured answer");
    };
    let current: Vec<&str> = current.into_iter().map(|at| slug_at(&rows, at)).collect();
    let changed: Vec<&str> = changed
        .iter()
        .map(|changed| slug_at(&rows, changed.concept))
        .collect();
    assert_eq!(current, ["capabilities/pay"]);
    assert_eq!(
        changed,
        ["capabilities/refund", "elements/store"],
        "a concept that names no code of its own is still judged by its elements"
    );
}

fn moved_to(now: &str, at: Option<&str>) -> PathChange {
    PathChange {
        later_names: vec![now.to_string()],
        ..dated(at)
    }
}

#[test]
fn a_moved_file_is_told_by_its_name_now_with_the_one_the_note_has() {
    let rows = rows(&[(
        "capabilities/pay.md",
        "---\nkind: capability\ntitle: Pay\npath: src/pay.ts\n---\n",
    )]);
    let git = git(
        &rows,
        &[("src/pay.ts", moved_to("lib/pay.ts", Some(NEWER)))],
    );
    let notes = CitingNotes::of_concepts(&rows, &around());
    let EvidenceReply::Measured { changed, .. } = notes.states(&git, &[HashSet::new()]) else {
        panic!("a measured answer");
    };
    let told = &changed[0];
    assert_eq!(
        (told.path.as_str(), told.cited_as.as_deref(), told.gone),
        ("lib/pay.ts", Some("src/pay.ts"), false)
    );
    assert_eq!(told.commit.as_deref(), Some(COMMIT));

    let only_moved = HashSet::from([(COMMIT.to_string(), "src/pay.ts".to_string())]);
    let EvidenceReply::Measured {
        current, changed, ..
    } = notes.states(&git, &[only_moved])
    else {
        panic!("a measured answer");
    };
    assert_eq!((current.len(), changed.len()), (1, 0));
}

#[test]
fn a_moved_file_is_cited_by_the_concept_that_has_its_earlier_name() {
    let files = [
        (
            "domains/lib.md",
            "---\nkind: domain\ntitle: Library\npath: lib\n---\n",
        ),
        (
            "capabilities/pay.md",
            "---\nkind: capability\ntitle: Pay\npath: src/pay.ts\n---\n",
        ),
    ];
    let mut folders = CodeFolders::default();
    folders.add("/work/shop", AROUND);
    let moved = code(
        "/work/shop",
        false,
        &[("src/pay.ts", moved_to("lib/pay.ts", Some(NEWER)))],
    );
    let paths = ["/work/shop/lib/pay.ts", "/work/shop/lib/cart.ts"].map(String::from);
    let reply = FileConcepts::of(&rows(&files), &around()).citing(&folders, &[moved], &paths);
    assert_eq!(
        reply,
        EvidenceReply::ConceptsCiting {
            concepts: vec![
                vec!["capability:pay".to_string()],
                vec!["domain:lib".to_string()]
            ]
        },
        "its own concept, not the folder it moved into"
    );
}

#[test]
fn a_past_commit_belongs_to_the_capability_whose_file_it_changed_under_any_name() {
    let rows = rows(&[(
        "capabilities/pay.md",
        "---\nkind: capability\ntitle: Pay\npath: ./src/pay.ts\n---\n",
    )]);
    let moved = PathChange {
        later_names: vec!["lib/pay.ts".to_string(), "core/pay.ts".to_string()],
        ..dated(Some(NEWER))
    };
    let git = git(&rows, &[("./src/pay.ts", moved)]);
    let paths = ["src/pay.ts", "lib/pay.ts", "core/pay.ts", "lib/other.ts"].map(String::from);
    let EvidenceReply::CitedBy { capabilities } = cited_by(&rows, &git.code, &paths, None) else {
        panic!("capabilities");
    };
    assert_eq!(capabilities, [vec![0], vec![0], vec![0], vec![]]);
}
