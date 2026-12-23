use std::collections::BTreeMap;

use confined_files::{MemoryFileIn, MemoryFolder, sha256_hex};
use open_folder::{Cancellation, OpenFolder};

use super::*;

mod contradictions;
mod names;
mod reviews;

const EMPTY: SourcesByState = SourcesByState {
    not_compiled: 0,
    compiled: 0,
    partial: 0,
    stale: 0,
    checking: 0,
    unreadable: 0,
};

/// A folder in memory, held, with the library its questions are answered from.
struct Opened {
    libraries: Libraries,
    files: BTreeMap<String, (i64, String)>,
    folder: OpenFolder,
    _files: Arc<MemoryFolder>,
}

impl Opened {
    fn new(files: &[(&str, &str)]) -> Self {
        let files: BTreeMap<_, _> = files
            .iter()
            .map(|&(path, text)| (path.to_string(), (1, text.to_string())))
            .collect();
        let (folder, memory) = open(&files);
        Self {
            libraries: Libraries::new(),
            files,
            folder,
            _files: memory,
        }
    }

    fn ask(&self, question: LibraryQuestion) -> LibraryReply {
        let held = HeldNotes::of(&self.folder);
        self.libraries.answer(held, &seoul(), question).unwrap()
    }

    fn rows(&self, base: Option<u32>, measured: Vec<MeasuredSource>) -> LibraryRows {
        match self.ask(LibraryQuestion::Rows { base, measured }) {
            LibraryReply::Rows(rows) => rows,
            other => panic!("rows, not {other:?}"),
        }
    }

    /// The hash of each source as it is, or `null` for one under `refused`.
    fn measured(&self, refused: &[&str]) -> Vec<MeasuredSource> {
        let files = self.files.iter();
        files
            .filter(|(path, _)| path.starts_with("sources/"))
            .map(|(path, (mtime, text))| MeasuredSource {
                path: path.clone(),
                mtime: *mtime,
                sha256: (!refused.contains(&path.as_str())).then(|| sha256_hex(text.as_bytes())),
            })
            .collect()
    }

    /// Every row, once everything is measured and read.
    fn settled(&self) -> LibraryRows {
        let first = self.rows(None, self.measured(&[]));
        let second = self.rows(Some(first.answer), Vec::new());
        assert!(!second.is_reading_pages);
        self.rows(None, self.measured(&[]))
    }
}

fn open(files: &BTreeMap<String, (i64, String)>) -> (OpenFolder, Arc<MemoryFolder>) {
    let memory = files
        .iter()
        .map(|(path, (modified_ms, text))| MemoryFileIn {
            relative: path.clone(),
            modified_ms: *modified_ms,
            bytes: Some(text.as_bytes().to_vec()),
        });
    let memory = MemoryFolder::new(memory.collect()).unwrap();
    let mut folder = OpenFolder::new(memory.root(), 1);
    folder.open(&Cancellation::default(), &mut |_| {});
    (folder, memory)
}

/// 2026-11-19 21:00 in Seoul.
fn seoul() -> LibraryReader {
    LibraryReader {
        now_ms: answer_format::iso_time::parse_iso("2026-11-19T12:00:00Z").unwrap(),
        zone: vec![ZoneOffset {
            from_ms: 0,
            minutes: 540,
        }],
        language: "en".to_string(),
    }
}

/// A page that cites `sources/<name>.md`, whose text is `name`, as `frontmatter` goes on to say.
fn citing(name: &str, frontmatter: &str) -> String {
    let hash = sha256_hex(name.as_bytes());
    format!(
        "---\ntitle: {name}\nsources:\n  - sources/{name}.md\nsource_hash:\n  sources/{name}.md: {hash}\n{frontmatter}---\n\nText.\n"
    )
}

fn all<Row>(splices: &[Splice<Row>]) -> Vec<&Row> {
    let rows = splices.iter().flat_map(|splice| &splice.rows);
    rows.map(|row| &**row).collect()
}

fn source<'a>(rows: &'a LibraryRows, path: &str) -> &'a LibrarySource {
    all(&rows.sources)
        .into_iter()
        .find(|row| &*row.path == path)
        .unwrap()
}

fn names(paths: &[Arc<str>]) -> Vec<&str> {
    paths.iter().map(|path| &**path).collect()
}

#[test]
fn a_source_is_compiled_only_by_a_page_that_read_all_of_it_as_it_is_now() {
    let old = citing("plan", "").replace(&sha256_hex(b"plan"), &"f".repeat(64));
    let half = "sources_truncated: [sources/plan.md]\n";
    let unhashed = "---\nsources: sources/plan.md\n---\n";
    let judged = |pages: &[&str]| {
        let slugs = ["wiki/a.md", "wiki/b.md"];
        let mut files = vec![("sources/plan.md", "plan")];
        files.extend(slugs.into_iter().zip(pages.iter().copied()));
        let folder = Opened::new(&files);
        source(&folder.settled(), "sources/plan.md").state
    };
    assert_eq!(judged(&[]), SourceCompileState::NotCompiled);
    assert_eq!(judged(&[unhashed]), SourceCompileState::Stale);
    assert_eq!(judged(&[&old]), SourceCompileState::Stale);
    assert_eq!(
        judged(&[&citing("plan", half)]),
        SourceCompileState::Partial
    );
    assert_eq!(
        judged(&[&citing("plan", ""), &old]),
        SourceCompileState::Stale
    );
    assert_eq!(
        judged(&[&citing("plan", half), &citing("plan", "")]),
        SourceCompileState::Compiled
    );
}

#[test]
fn a_source_nobody_measured_is_being_checked_and_one_that_refuses_is_unreadable() {
    let (plan, terms) = (citing("plan", ""), citing("terms", ""));
    let folder = Opened::new(&[
        ("sources/plan.md", "plan"),
        ("sources/terms.md", "terms"),
        ("sources/spare.md", "spare"),
        ("wiki/plan.md", &plan),
        ("wiki/terms.md", &terms),
    ]);
    let first = folder.rows(None, Vec::new());
    let state = |rows: &LibraryRows, path| source(rows, path).state;
    assert_eq!(
        state(&first, "sources/plan.md"),
        SourceCompileState::Checking
    );
    assert_eq!(
        names(&first.unmeasured),
        ["sources/plan.md", "sources/terms.md"]
    );
    assert_eq!(first.needs_compile, 1);

    let measured = folder.measured(&["sources/terms.md"]);
    let second = folder.rows(Some(first.answer), measured);
    assert_eq!(
        state(&second, "sources/plan.md"),
        SourceCompileState::Compiled
    );
    assert_eq!(
        state(&second, "sources/terms.md"),
        SourceCompileState::Unreadable
    );
    assert!(second.unmeasured.is_empty());
    // The source nobody cites said the same before.
    assert_eq!(all(&second.sources).len(), 2);
}

#[test]
fn a_measurement_of_an_older_version_of_a_file_says_nothing() {
    let plan = citing("plan", "");
    let folder = Opened::new(&[("sources/plan.md", "plan"), ("wiki/plan.md", &plan)]);
    let mut measured = folder.measured(&[]);
    measured[0].mtime -= 1;
    let rows = folder.rows(None, measured);
    assert_eq!(
        source(&rows, "sources/plan.md").state,
        SourceCompileState::Checking
    );
}

#[test]
fn a_source_names_each_page_written_from_it_and_those_to_write_again() {
    let current = citing("plan", "compiled_at: 2026-11-18T23:30:00Z\n");
    let old = citing("plan", "").replace(&sha256_hex(b"plan"), &"f".repeat(64));
    let answer = citing("plan", "").replace(&sha256_hex(b"plan"), "unmeasured");
    let folder = Opened::new(&[
        ("sources/plan.md", "plan"),
        ("wiki/plan.md", &current),
        ("wiki/older.md", &old),
        ("wiki/answers/kept.md", &answer),
        (
            "wiki/filed.md",
            "---\nkind: domain\nsources: [sources/plan.md]\n---\n",
        ),
    ]);
    let rows = folder.settled();
    let plan = source(&rows, "sources/plan.md");
    assert_eq!(plan.state, SourceCompileState::Stale);
    assert_eq!(
        names(&plan.cited_by),
        ["wiki/answers/kept", "wiki/older", "wiki/plan"]
    );
    assert_eq!(names(&plan.review_pages), ["wiki/older"]);
    // Both pages are about it; the dated one is the newer.
    assert_eq!(plan.page.as_deref(), Some("wiki/plan"));
    assert!(plan.needs_compile);
    let freshness = plan.write_ups.iter().map(|page| page.freshness);
    assert_eq!(
        freshness.collect::<Vec<_>>(),
        [
            WriteUpFreshness::Unchecked,
            WriteUpFreshness::Behind,
            WriteUpFreshness::Current
        ]
    );
}

#[test]
fn a_saved_answer_neither_changes_a_source_nor_writes_it_up() {
    let page = citing("plan", "compiled_at: 2026-11-18T23:30:00Z\n");
    let answer = citing("plan", "").replace(&sha256_hex(b"plan"), "unmeasured");
    let other = answer.replace("unmeasured", &"f".repeat(64));
    let spare = citing("spare", "");
    let folder = Opened::new(&[
        ("sources/plan.md", "plan"),
        ("sources/spare.md", "spare"),
        ("wiki/plan.md", &page),
        ("wiki/answers/one.md", &answer),
        ("wiki/answers/two.md", &other),
        ("wiki/answers/three.md", &spare),
    ]);
    let rows = folder.settled();
    let plan = source(&rows, "sources/plan.md");
    assert_eq!(plan.state, SourceCompileState::Compiled);
    assert!(!plan.needs_compile && plan.review_pages.is_empty());
    let spare = source(&rows, "sources/spare.md");
    assert_eq!(spare.state, SourceCompileState::NotCompiled);
    // 23:30 UTC on the 18th is the 19th in Seoul.
    assert_eq!((rows.needs_compile, rows.progress.today), (1, 1));
    let LibraryReply::WikiColumn(column) = folder.ask(LibraryQuestion::WikiColumn {
        findings: Vec::new(),
        whole: None,
        named: vec!["wiki/answers/one".to_string()],
    }) else {
        panic!("the column");
    };
    assert!(!column.named[0].reasons.contains(&WikiRowReason::Unhashed));
}

/// `wiki/plan.md`, about `sources/plan.md`, that also cites `sources/terms.md`.
fn citing_beside() -> String {
    let terms = sha256_hex(b"terms");
    citing("plan", "")
        .replace(
            "plan.md\nsource_hash",
            "plan.md\n  - sources/terms.md\nsource_hash",
        )
        .replace(
            "source_hash:\n",
            &format!("source_hash:\n  sources/terms.md: {terms}\n"),
        )
}

#[test]
fn a_source_cited_beside_another_is_done_only_once_a_finished_run_named_it() {
    let page = citing_beside();
    let mut files = vec![
        ("sources/plan.md", "plan"),
        ("sources/terms.md", "terms"),
        ("wiki/plan.md", &*page),
    ];
    let state = |files: &[(&str, &str)]| {
        let rows = Opened::new(files).settled();
        let terms = source(&rows, "sources/terms.md");
        assert_eq!(names(&terms.cited_by), ["wiki/plan"]);
        assert_eq!(terms.page, None);
        (terms.state, terms.needs_compile)
    };
    assert_eq!(state(&files), (SourceCompileState::NotCompiled, true));
    let log = |sources: &str| {
        format!(
            "# Wiki log\n\n## [2026-11-19T01:00:00Z] compile | {sources} \u{2192} plan (new) | agent:claude\n"
        )
    };
    let other = log("sources/plan.md");
    files.push(("wiki/_log.md", &other));
    assert_eq!(state(&files), (SourceCompileState::NotCompiled, true));
    let named = log("sources/plan.md, sources/terms.md");
    files.pop();
    files.push(("wiki/_log.md", &named));
    assert_eq!(state(&files), (SourceCompileState::Compiled, false));
}

#[test]
fn the_changed_sources_are_one_number_everywhere() {
    // `wiki/plan.md` is current for its own source and behind for the one it cites beside it.
    let page = citing_beside().replace(&sha256_hex(b"terms"), &"f".repeat(64));
    let folder = Opened::new(&[
        ("sources/plan.md", "plan"),
        ("sources/terms.md", "terms"),
        ("wiki/plan.md", &page),
        ("wiki/terms.md", &citing("terms", "")),
    ]);
    let rows = folder.settled();
    let terms = source(&rows, "sources/terms.md");
    assert_eq!(terms.state, SourceCompileState::Stale);
    assert_eq!(names(&terms.review_pages), ["wiki/plan"]);
    assert_eq!((rows.progress.by_state.stale, rows.needs_compile), (1, 1));
}

#[test]
fn a_page_finds_its_source_in_whatever_form_either_path_is_written() {
    let decomposed = "\u{1112}\u{116c}\u{110b}\u{1174}";
    let hash = sha256_hex(b"minutes");
    let page = format!(
        "---\nsources: sources/{decomposed}.md\nsource_hash:\n  sources/{decomposed}.md: {}\n---\n",
        hash.to_uppercase()
    );
    let folder = Opened::new(&[("sources/회의.md", "minutes"), ("wiki/minutes.md", &page)]);
    let rows = folder.settled();
    assert_eq!(
        source(&rows, "sources/회의.md").state,
        SourceCompileState::Compiled
    );
    assert_eq!(
        names(&all(&rows.pages)[0].source_paths),
        ["sources/회의.md"]
    );
}

#[test]
fn an_empty_file_waits_for_no_page_until_one_was_written_from_it() {
    let plan = citing("plan", "");
    let folder = Opened::new(&[
        ("sources/blank.md", ""),
        ("sources/plan.md", ""),
        ("wiki/plan.md", &plan),
    ]);
    let rows = folder.settled();
    assert!(source(&rows, "sources/blank.md").is_blank);
    assert_eq!(
        source(&rows, "sources/plan.md").state,
        SourceCompileState::Stale
    );
    assert_eq!((rows.needs_compile, rows.progress.blank), (1, 1));
}

#[test]
fn progress_counts_compiled_sources_on_the_day_their_page_records() {
    let pages = [
        ("a", "compiled_at: 2026-11-17T01:00:00Z\n"),
        ("b", "compiled_at: 2026-11-18T01:00:00Z\n"),
        ("c", "compiled_at: 2026-11-18T23:30:00Z\n"),
        ("d", "compiled_at: 2026-11-19\n"),
        ("later", "compiled_at: 2026-11-21T00:00:00Z\n"),
        ("undated", "compiled_at: build 12\n"),
        ("half", "sources_truncated: [sources/half.md]\n"),
    ];
    let files: Vec<[(String, String); 2]> = pages
        .iter()
        .map(|(name, says)| {
            [
                (format!("sources/{name}.md"), (*name).to_string()),
                (format!("wiki/{name}.md"), citing(name, says)),
            ]
        })
        .collect();
    let files: Vec<(&str, &str)> = files
        .iter()
        .flatten()
        .map(|(path, text)| (path.as_str(), text.as_str()))
        .collect();
    let progress = Opened::new(&files).settled().progress;
    let counted = SourcesByState {
        compiled: 6,
        partial: 1,
        ..EMPTY
    };
    assert_eq!(progress.by_state, counted);
    assert_eq!((progress.total, progress.compiled), (7, 6));
    assert_eq!((progress.today, progress.undated), (2, 2));
    let points = progress
        .series
        .iter()
        .map(|point| (&*point.start, point.count));
    assert_eq!(
        points.collect::<Vec<_>>(),
        [("2026-11-17", 1), ("2026-11-18", 2), ("2026-11-19", 4)]
    );
}

/// Progress over one source compiled on `first` and one compiled today.
fn progress_since(first: &str) -> SourceProgress {
    let reader = seoul();
    let row = |day| LibrarySource {
        path: "sources/a.md".into(),
        state: SourceCompileState::Compiled,
        folder: "root".into(),
        is_blank: false,
        needs_compile: false,
        cited_by: Vec::new(),
        page: None,
        review_pages: Vec::new(),
        compiled_day: reader.recorded_day(day),
        write_ups: Vec::new(),
    };
    progress::source_progress(&[row(first), row("2026-11-19")], &reader)
}

#[test]
fn the_line_is_drawn_by_days_then_weeks_then_months_and_never_past_its_points() {
    let ends = |progress: &SourceProgress, at: usize| {
        let point = &progress.series[at];
        (point.start.clone(), point.end.clone(), point.count)
    };
    let of = |start: &str, end: &str, count| (start.to_string(), end.to_string(), count);

    assert_eq!(progress_since("2026-08-22").unit, SourceProgressUnit::Day);
    // 2026-05-03 is a Sunday: the first point is that one day, then whole weeks from Monday.
    let weeks = progress_since("2026-05-03");
    assert_eq!(
        (weeks.unit, weeks.series.len()),
        (SourceProgressUnit::Week, 30)
    );
    assert_eq!(ends(&weeks, 0), of("2026-05-03", "2026-05-03", 1));
    assert_eq!(ends(&weeks, 29), of("2026-11-16", "2026-11-19", 2));
    let months = progress_since("2000-01-03");
    assert_eq!((months.unit, months.step), (SourceProgressUnit::Month, 3));
    assert_eq!(ends(&months, 0), of("2000-01-03", "2000-03-31", 1));
    assert!(months.series.len() <= 120);
    assert_eq!(months.series.last().unwrap().count, 2);
}

#[test]
fn pages_are_read_after_the_first_answer_and_judged_against_the_folder() {
    let page = "---\ntitle: Plan\nsummary: What the plan is for.\ndescribes: [domains/pay, domains/gone]\n---\n\nText.\n";
    let folder = Opened::new(&[
        ("domains/pay.md", "---\nkind: domain\n---\n"),
        ("wiki/plan.md", page),
        (
            "wiki/answers/kept.md",
            "---\ntitle: Kept\nsummary: A retained answer revision.\n---\n\n## Summary\n\n14 days. More.\n\n## Facts\n",
        ),
        ("wiki/_log.md", "# Log\n"),
    ]);
    let first = folder.rows(None, Vec::new());
    assert!(first.is_reading_pages);
    assert!(all(&first.pages).iter().all(|page| page.verdict.is_none()));
    let fixed_line = |page: &&LibraryPage| page.summary.contains("retained answer");
    assert!(!all(&first.pages).iter().any(fixed_line));

    let second = folder.rows(Some(first.answer), Vec::new());
    assert!(!second.is_reading_pages);
    let pages = all(&second.pages);
    let [kept, plan] = pages.as_slice() else {
        panic!("the two pages, not {pages:?}");
    };
    assert_eq!(names(&plan.describes), ["domains/pay"]);
    assert_eq!(&*plan.summary, "What the plan is for.");
    let verdict = plan.verdict.as_ref().unwrap();
    let codes: Vec<&str> = verdict
        .problems
        .iter()
        .map(|problem| &*problem.code)
        .collect();
    assert!(!verdict.ok && codes.contains(&"describes-target-missing"));
    assert!(kept.verdict.is_some());
    assert_eq!(&*kept.summary, "14 days. More.");

    let third = folder.rows(Some(second.answer), Vec::new());
    assert!(third.pages.is_empty() && third.sources.is_empty());
}

#[test]
fn an_answer_is_told_again_whole_when_the_one_held_is_not_the_last() {
    let folder = Opened::new(&[("sources/a.md", "a")]);
    let first = folder.rows(None, Vec::new());
    let again = LibraryQuestion::Rows {
        base: Some(first.answer + 1),
        measured: Vec::new(),
    };
    assert_eq!(folder.ask(again), LibraryReply::BaseForgotten);
    assert_eq!(all(&folder.rows(None, Vec::new()).sources).len(), 1);
}

#[test]
fn the_newest_page_is_by_its_own_date_and_then_by_slug() {
    let dated = |day: &str| format!("---\ncompiled_at: {day}\n---\n");
    let (old, new) = (dated("2026-11-01"), dated("2026-11-02"));
    let folder = Opened::new(&[
        ("wiki/b.md", &old),
        ("wiki/a.md", &old),
        ("wiki/answers/q.md", &new),
        ("wiki/_log.md", &dated("2026-12-01")),
    ]);
    let rows = folder.rows(None, Vec::new());
    assert_eq!(rows.newest_page.as_deref(), Some("wiki/answers/q"));
    assert_eq!(rows.newest_written_up.as_deref(), Some("wiki/a"));
}

#[test]
fn the_column_lists_each_page_once_the_ones_to_look_at_first() {
    let stale = citing("plan", "").replace(&sha256_hex(b"plan"), &"f".repeat(64));
    let folder = Opened::new(&[
        ("sources/plan.md", "plan"),
        ("wiki/plan.md", &stale),
        ("wiki/notes/one.md", "---\ntitle: One\n---\n"),
        ("wiki/plain.md", &citing("plan", "")),
    ]);
    folder.rows(None, folder.measured(&[]));
    let asked = LibraryQuestion::WikiColumn {
        findings: vec![CheckFinding {
            code: CheckFindingCode::Superseded,
            pages: vec!["notes/one".to_string()],
        }],
        whole: Some("attention".to_string()),
        named: vec!["wiki/plan".to_string(), "wiki/gone".to_string()],
    };
    let LibraryReply::WikiColumn(column) = folder.ask(asked) else {
        panic!("the column");
    };
    let groups: Vec<_> = column
        .groups
        .iter()
        .map(|group| (group.key, group.count))
        .collect();
    assert_eq!(groups, [("attention", 2), ("documents", 1)]);
    let whole = column.whole.unwrap().rows;
    let one = whole.iter().find(|row| &*row.slug == "wiki/notes/one");
    assert_eq!(one.unwrap().reasons, [WikiRowReason::Superseded]);
    let [plan] = column.named.as_slice() else {
        panic!("the one page there is");
    };
    assert_eq!((&*plan.slug, plan.group), ("wiki/plan", "attention"));
    assert_eq!(plan.reasons, [WikiRowReason::Stale]);
}

fn table(pick: Option<TablePick>) -> TableAsked {
    TableAsked {
        grouping: None,
        has_read_all: true,
        sort: TableSort {
            column: TableColumn::Waiting,
            descending: true,
        },
        pick,
        waiting_named: 2,
    }
}

#[test]
fn the_table_folds_alike_folders_and_says_what_a_pick_of_them_stands_for() {
    let paths: Vec<String> = (1..=6)
        .map(|at| format!("sources/batch-{at}/a.md"))
        .collect();
    let files: Vec<(&str, &str)> = paths.iter().map(|path| (path.as_str(), "text")).collect();
    let folder = Opened::new(&files);
    let drawn = |asked| match folder.ask(LibraryQuestion::SourcesTable(asked)) {
        LibraryReply::SourcesTable(table) => table,
        other => panic!("the table, not {other:?}"),
    };
    let asked = table(None);
    let reply = drawn(asked.clone());
    assert_eq!((reply.folders, reply.rows.len()), (6, 1));
    let alike = reply.rows.iter().find(|row| row.alike.is_some()).unwrap();
    let LibraryReply::FoldersAlike { keys } = folder.ask(LibraryQuestion::FoldersAlike {
        key: alike.key.clone(),
        table: asked,
    }) else {
        panic!("the folders");
    };
    assert_eq!(keys.len(), 6);

    let pick = TablePick {
        grouping: TableGrouping::Folder,
        keys,
    };
    let picked = drawn(table(Some(pick))).picked.unwrap();
    assert!(picked.row.is_some() && !picked.is_gone);
    assert_eq!(
        names(&picked.waiting),
        ["sources/batch-1/a.md", "sources/batch-2/a.md"]
    );
    let gone = TablePick {
        grouping: TableGrouping::Folder,
        keys: vec!["folder:gone".to_string()],
    };
    assert!(drawn(table(Some(gone))).picked.unwrap().is_gone);
}

#[test]
fn a_round_judges_the_pages_it_watches_from_its_own_hashes() {
    let (plan, terms) = (citing("plan", ""), citing("terms", ""));
    let folder = Opened::new(&[
        ("sources/plan.md", "plan"),
        ("sources/terms.md", "terms"),
        ("sources/spare.md", "spare"),
        ("wiki/plan.md", &plan),
        ("wiki/legal/terms.md", &terms),
        ("wiki/_log.md", "# Log\n"),
    ]);
    // What the Library holds says both are compiled; the pass measured other bytes.
    folder.rows(None, folder.measured(&[]));
    let round = |scope: RoundScope| {
        let mut measured = folder.measured(&[]);
        for file in &mut measured {
            file.sha256 = Some("f".repeat(64));
        }
        let asked = LibraryQuestion::Round {
            scope: Some(scope),
            measured,
            sources: vec!["sources/spare.md".to_string()],
        };
        match folder.ask(asked) {
            LibraryReply::Round { check, sources, .. } => (check.unwrap(), sources.len()),
            other => panic!("the round, not {other:?}"),
        }
    };
    let whole = RoundScope {
        paths: Vec::new(),
        own_documents_only: false,
        from_service: Vec::new(),
    };
    let (check, rows) = round(whole.clone());
    assert_eq!((check.checked, check.not_compiled, rows), (2, 1, 3));
    assert_eq!(
        names(&check.stale_sources),
        ["sources/plan.md", "sources/terms.md"]
    );
    let (check, _) = round(RoundScope {
        paths: vec!["wiki/legal".to_string()],
        ..whole.clone()
    });
    assert_eq!(check.checked, 1);
    assert_eq!(names(&check.stale_pages), ["wiki/legal/terms"]);
    let (check, _) = round(RoundScope {
        own_documents_only: true,
        from_service: vec!["sources/terms.md".to_string()],
        ..whole
    });
    assert_eq!(names(&check.stale_pages), ["wiki/plan"]);
}

#[test]
fn a_round_counts_a_page_when_it_or_a_source_it_cites_is_under_a_chosen_folder() {
    let (changed, current) = (citing("plan", ""), citing("terms", ""));
    let folder = Opened::new(&[
        ("sources/plan.md", "another plan"),
        ("sources/terms.md", "terms"),
        ("wiki/plan.md", &changed),
        ("wiki/terms.md", &current),
        ("wiki/answers/kept.md", &changed),
        ("notes/day.md", "# A day\n"),
    ]);
    let round = |paths: &[&str]| {
        let asked = LibraryQuestion::Round {
            scope: Some(RoundScope {
                paths: paths.iter().map(ToString::to_string).collect(),
                own_documents_only: false,
                from_service: Vec::new(),
            }),
            measured: folder.measured(&[]),
            sources: Vec::new(),
        };
        let LibraryReply::Round { check, .. } = folder.ask(asked) else {
            panic!("the round");
        };
        check.unwrap()
    };
    for paths in [&[][..], &["sources"], &["wiki"]] {
        let check = round(paths);
        assert_eq!(check.checked, 2, "{paths:?}");
        assert_eq!(names(&check.stale_pages), ["wiki/plan"], "{paths:?}");
        assert_eq!(names(&check.stale_sources), ["sources/plan.md"]);
    }
    // A saved answer is reviewed on its own, so a round never judges one.
    for paths in [&["notes"][..], &["wiki/answers"]] {
        let check = round(paths);
        assert_eq!(check.checked, 0, "{paths:?}");
        assert!(check.stale_pages.is_empty() && check.stale_sources.is_empty());
    }
}

#[test]
fn a_source_tells_each_cited_place_with_the_pages_that_name_it() {
    let citing = |title: &str, text: &str| {
        format!("---\ntitle: {title}\nsources: [sources/plan.md]\n---\n\n{text}\n")
    };
    let first = citing(
        "First",
        "- A. [[src:sources/plan.md#l3]] [[src:sources/other.md#l9]]\n- B. [[src:sources/plan.md#l3]]",
    );
    let second = citing(
        "Second",
        "- C. [[src:sources/plan.md#l3]] [[src:sources/plan.md#l5]]",
    );
    let folder = Opened::new(&[
        ("sources/plan.md", "plan"),
        ("wiki/a.md", &first),
        ("wiki/b.md", &second),
        ("wiki/_log.md", "[[src:sources/plan.md#l7]]"),
    ]);
    folder.settled();
    let source = "sources/plan.md".to_string();
    let LibraryReply::CitedPlaces { places } = folder.ask(LibraryQuestion::CitedPlaces { source })
    else {
        panic!("places");
    };
    let told: Vec<(&str, Vec<&str>)> = places
        .iter()
        .map(|place| {
            (
                &*place.anchor,
                place.pages.iter().map(|page| &*page.title).collect(),
            )
        })
        .collect();
    assert_eq!(
        told,
        [("l3", vec!["First", "Second"]), ("l5", vec!["Second"])]
    );
}

fn answer(thread: Option<&str>, previous: Option<&str>, at: u32) -> String {
    let edge = |key: &str, name: Option<&str>| {
        name.map_or_else(String::new, |name| format!("{key}: wiki/answers/{name}\n"))
    };
    format!(
        "---\ntitle: When?\ncompiled_at: 2026-11-{at:02}T00:00:00Z\nsources: [sources/plan.md]\n{}{}---\n\n## Summary\n\nText.\n",
        edge("answer_thread", thread),
        edge("answer_previous", previous),
    )
}

fn answers_of(files: &[(&str, &str)]) -> (Opened, BTreeMap<String, AnswerStanding>) {
    let opened = Opened::new(files);
    let rows = opened.rows(None, Vec::new());
    let standings = all(&rows.pages).into_iter().filter_map(|page| {
        let name = page.slug.strip_prefix("wiki/answers/")?.to_string();
        Some((name, (**page.answer.as_ref()?).clone()))
    });
    let standings = standings.collect();
    (opened, standings)
}

#[test]
fn a_question_has_one_current_answer_and_the_ones_it_replaced_are_listed_nowhere() {
    let first = answer(None, None, 1);
    let second = answer(Some("a"), Some("a"), 2);
    let third = answer(Some("a"), Some("b"), 3);
    let (opened, standings) = answers_of(&[
        ("sources/plan.md", "plan"),
        ("wiki/answers/a.md", &first),
        ("wiki/answers/b.md", &second),
        ("wiki/answers/c.md", &third),
    ]);
    assert_eq!(
        standings["a"].replaced_by.as_deref(),
        Some("wiki/answers/c")
    );
    assert_eq!(
        standings["b"].replaced_by.as_deref(),
        Some("wiki/answers/c")
    );
    assert_eq!(standings["c"].replaced_by, None);
    assert_eq!(
        names(&standings["c"].earlier),
        ["wiki/answers/b", "wiki/answers/a"]
    );
    let column = LibraryQuestion::WikiColumn {
        findings: Vec::new(),
        whole: Some("documents".to_string()),
        named: vec!["wiki/answers/a".to_string()],
    };
    let LibraryReply::WikiColumn(column) = opened.ask(column) else {
        panic!("a column");
    };
    let listed: Vec<&str> = column
        .groups
        .iter()
        .flat_map(|group| &group.rows)
        .map(|row| &*row.slug)
        .collect();
    assert_eq!(listed, ["wiki/answers/c"]);
    assert!(column.named.is_empty());
    let rows = opened.rows(None, Vec::new());
    assert_eq!(
        names(&source(&rows, "sources/plan.md").cited_by),
        ["wiki/answers/c"]
    );
}

#[test]
fn two_revisions_of_one_answer_both_stand_and_neither_wins_by_its_date() {
    let first = answer(None, None, 1);
    let one = answer(Some("a"), Some("a"), 2);
    let other = answer(Some("a"), Some("a"), 3);
    let (_, standings) = answers_of(&[
        ("wiki/answers/a.md", &first),
        ("wiki/answers/b.md", &one),
        ("wiki/answers/c.md", &other),
    ]);
    assert_eq!(
        standings["a"].replaced_by.as_deref(),
        Some("wiki/answers/c")
    );
    for name in ["b", "c"] {
        assert_eq!(standings[name].replaced_by, None);
        assert_eq!(standings[name].alternatives, 2);
        assert_eq!(names(&standings[name].earlier), ["wiki/answers/a"]);
    }
}

#[test]
fn an_answer_whose_history_is_broken_stays_current_and_says_so() {
    let gone = answer(Some("lost"), Some("lost"), 1);
    let after = answer(Some("lost"), Some("gone"), 2);
    let round = answer(Some("round"), Some("trip"), 1);
    let trip = answer(Some("round"), Some("round"), 2);
    let other = answer(None, Some("gone"), 3);
    let named = answer(None, None, 1).replace("sources:", "answer_thread: plans\nsources:");
    let (_, standings) = answers_of(&[
        ("wiki/answers/gone.md", &gone),
        ("wiki/answers/after.md", &after),
        ("wiki/answers/round.md", &round),
        ("wiki/answers/trip.md", &trip),
        ("wiki/answers/other.md", &other),
        ("wiki/answers/named.md", &named),
    ]);
    let problem = |name: &str| standings[name].history_problem;
    assert_eq!(
        standings["gone"].replaced_by.as_deref(),
        Some("wiki/answers/after")
    );
    assert_eq!(problem("after"), Some(AnswerHistoryProblem::Missing));
    for name in ["round", "trip"] {
        assert_eq!(problem(name), Some(AnswerHistoryProblem::Cycle));
        assert_eq!(standings[name].replaced_by, None);
    }
    assert_eq!(problem("other"), Some(AnswerHistoryProblem::Invalid));
    assert_eq!(problem("named"), Some(AnswerHistoryProblem::Invalid));
}

fn attention_of(folder: &Opened, findings: Vec<CheckFinding>) -> Vec<String> {
    let asked = LibraryQuestion::WikiColumn {
        findings,
        whole: Some("attention".to_string()),
        named: Vec::new(),
    };
    let LibraryReply::WikiColumn(column) = folder.ask(asked) else {
        panic!("the column");
    };
    let rows = column.whole.map_or_else(Vec::new, |whole| whole.rows);
    rows.iter().map(|row| row.slug.to_string()).collect()
}

#[test]
fn a_missing_link_marks_no_page_and_a_replaced_claim_marks_the_older_one() {
    let folder = Opened::new(&[
        ("wiki/rule.md", "---\ntitle: Rule\n---\n"),
        ("wiki/decision.md", "---\ntitle: Decision\n---\n"),
    ]);
    let found = |code| CheckFinding {
        code,
        pages: vec!["wiki/rule".to_string(), "wiki/decision".to_string()],
    };
    let missing = attention_of(&folder, vec![found(CheckFindingCode::MissingLink)]);
    assert!(missing.is_empty());
    let replaced = attention_of(&folder, vec![found(CheckFindingCode::Superseded)]);
    assert_eq!(replaced, ["wiki/rule"]);
}

#[test]
fn a_link_is_asked_for_only_between_pages_about_one_source_and_never_to_an_answer() {
    let about = |sources: &str| format!("---\ntitle: A\nsources: [{sources}]\n---\n\nText.\n");
    let folder = Opened::new(&[
        ("sources/rule.md", "rule"),
        ("sources/notes.md", "notes"),
        ("wiki/rule.md", &about("sources/rule.md")),
        ("wiki/again.md", &about("sources/rule.md")),
        ("wiki/notes.md", &about("sources/notes.md, sources/rule.md")),
        (
            "wiki/answers/a.md",
            &about("sources/rule.md, sources/notes.md"),
        ),
    ]);
    let rows = folder.settled();
    let asks_for = |slug: &str, code: &str| {
        let pages = all(&rows.pages);
        let page = pages.iter().find(|page| &*page.slug == slug).unwrap();
        let problems = &page.verdict.as_ref().unwrap().problems;
        problems
            .iter()
            .filter(|problem| problem.code == code)
            .count()
    };
    let unlinked = "shared-source-unlinked";
    assert_eq!(asks_for("wiki/rule", unlinked), 1);
    assert_eq!(asks_for("wiki/again", unlinked), 1);
    assert_eq!(asks_for("wiki/notes", unlinked), 0);
    assert_eq!(asks_for("wiki/answers/a", unlinked), 0);
    assert_eq!(asks_for("wiki/answers/a", "orphan-page"), 0);
    assert_eq!(asks_for("wiki/notes", "orphan-page"), 1);
}
