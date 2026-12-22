//! `app-files.toml` against the code: every write call of the Rust the app ships is of a file on the
//! list, and every line of the list is written by the functions it names (R-PERS-1); every line but
//! scratch has the test that a newer build's file is kept as it is (T22).
//!
//! A write call is a call of the standard library, `rustix`, `windows-sys`, SQLite or a plugin that
//! makes, renames or fills a file, found where `use` lines lead, or a call of a function of ours that
//! passes its caller's path on (`other_writers.rs`). It does not see: which path a listed function
//! writes, beyond the file names it spells; a call only a macro makes, unless a plain search of the
//! macro's body finds its name, which fails; a write a dependency makes by itself; what another
//! program the app starts writes (`git`, `npm`, `tar`, an agent); a folder made or a file removed; and
//! whether `kind`, `format`, `format_of` and `cap` are true.

#![expect(
    clippy::disallowed_methods,
    clippy::indexing_slicing,
    clippy::panic,
    reason = "this test reads the shipped source, which is no vault; a helper outside a test may fail it"
)]

#[path = "app_files_inventory/file_list.rs"]
mod file_list;
#[path = "app_files_inventory/other_writers.rs"]
mod other_writers;
#[path = "app_files_inventory/shipped_source.rs"]
mod shipped_source;
#[path = "app_files_inventory/write_calls.rs"]
mod write_calls;

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use file_list::{Line, Place};
use other_writers::{NO_APP_FILE, PASSES_ON};
use shipped_source::ShippedSource;
use write_calls::Function;

const UNLISTED: &str = "[R-PERS-1] this path is not in app-files.toml: add its line with an owner \
                        and a kind: record, derived, log or scratch";
/// Fewer files than this means the walk broke; the shipped crates hold about 1,200.
const FILES_AT_LEAST: usize = 1_000;

/// The lines with no newer-build case yet, by the slice of `docs/architecture/migration.md` that
/// gives them one. An entry goes with its case; none is added.
const NO_CASE_YET: [(&str, &[&str]); 3] = [
    ("S10", &["workshop-cleanup.log"]),
    (
        "S28",
        &[
            ".ontology-atlas/activity.jsonl",
            ".ontology-atlas/agent-activity.json",
            ".ontology-atlas/connectors.json",
            ".ontology-atlas/llm-audit.jsonl",
            ".ontology-atlas/map-check-result.json",
            ".ontology-atlas/map-check-schedule.json",
            ".ontology-atlas/rounds-ledger.jsonl",
            ".ontology-atlas/rounds.json",
        ],
    ),
    (
        "S29",
        &[
            ".ontology-atlas/acp-work.jsonl",
            ".ontology-atlas/analyses/<record>.md",
            ".ontology-atlas/library-collections.json",
            ".ontology-atlas/map-analysis.jsonl",
            ".ontology-atlas/meaning-transitions/<record>.md",
            ".ontology-atlas/meaning-transitions/artifacts/<sha256>.artifact",
            ".ontology-atlas/removed/<time>/<path>",
            ".ontology-atlas/undone/<round>/<path>",
            ".ontology-atlas/undone/<run>/<path>",
            "agent-config/claude-acp/.atlas-signed-in-here",
            "agent-undo/<vault key>/content/<number>.pack",
            "agent-undo/<vault key>/content/index.txt",
            "agent-undo/<vault key>/open-turn.json",
            "agent-undo/<vault key>/vault-root",
            "agent-undo/<vault key>/vault-scan.json",
            "bin/<program>",
            "bin/<program>.version",
            "granted-source-roots.json",
            "granted-vault-roots.json",
            "harness-improve/<repository key>/dismissed.json",
            "harness-improve/<repository key>/findings.json",
            "harness-improve/<repository key>/ledger.json",
            "harness-improve/<repository key>/state.json",
            "harness-improve/<repository key>/versions/<time>-<number>-<name>",
            "models/bge-m3/download/open-run.json",
            "models/bge-m3/manifest.json",
            "public-pr-copies/copies.json",
            "public-pr-copies/lock",
            "source-briefing/.ontology-atlas/llm-audit.jsonl",
        ],
    ),
];

/// The build-per-folder case of the derived index: two builds keep two folders, so neither meets
/// the other's file.
const INDEX_CASE: &str = "a_second_build_keeps_the_first_builds_index";

fn workspace() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

struct Inventory<'a> {
    functions: &'a [Function],
    lines: &'a [Line],
    passes_on: &'a [&'a str],
    no_app_file: &'a [&'a str],
}

impl<'a> Inventory<'a> {
    fn offences(&self) -> Vec<String> {
        let helpers: Vec<&Function> = self
            .functions
            .iter()
            .filter(|function| self.passes_on.contains(&function.name.as_str()))
            .collect();
        let mut writers: BTreeMap<&str, (BTreeSet<String>, BTreeSet<&str>)> = BTreeMap::new();
        for function in self.functions {
            let calls = function.write_calls(&helpers);
            if !calls.is_empty() {
                let (all_calls, texts) = writers.entry(&function.name).or_default();
                all_calls.extend(calls);
                texts.extend(self.texts_of(function));
            }
        }
        let mut offences = self.unlisted(&writers);
        offences.extend(self.in_macros(&helpers));
        offences.extend(self.idle_entries(&writers));
        offences.extend(self.dead_lines(&writers));
        offences
    }

    /// The texts a function spells, those of the constants it names included.
    fn texts_of(&self, function: &'a Function) -> impl Iterator<Item = &'a str> {
        let named: BTreeSet<&str> = function.named().collect();
        self.functions
            .iter()
            .filter(move |other| named.contains(other.name.as_str()))
            .chain([function])
            .flat_map(|other| other.texts.iter().map(String::as_str))
    }

    fn unlisted(
        &self,
        writers: &BTreeMap<&str, (BTreeSet<String>, BTreeSet<&str>)>,
    ) -> Vec<String> {
        let listed: BTreeSet<String> = self.lines.iter().flat_map(Line::writers).collect();
        let names: BTreeSet<&str> = self.lines.iter().filter_map(Line::fixed_name).collect();
        let mut offences = Vec::new();
        for (writer, (calls, texts)) in writers {
            let known = self.passes_on.contains(writer) || self.no_app_file.contains(writer);
            if known && listed.contains(*writer) {
                offences.push(format!(
                    "`{writer}` is both a line's writer and one of `other_writers.rs`"
                ));
            } else if known {
                continue;
            } else if !listed.contains(*writer) {
                offences.push(format!(
                    "{UNLISTED}: `{writer}` calls {calls:?}. A function that writes the path its caller \
                     gives goes in `other_writers.rs` instead"
                ));
                continue;
            }
            for name in texts.iter().filter_map(|text| file_name_in(text)) {
                if !names.contains(name) {
                    offences.push(format!("{UNLISTED}: `{writer}` names `{name}`"));
                }
            }
        }
        offences
    }

    fn in_macros(&self, helpers: &[&Function]) -> Vec<String> {
        self.functions
            .iter()
            .filter_map(|function| {
                let found = function.in_macros(helpers);
                (!found.is_empty()).then(|| {
                    format!(
                        "{UNLISTED}: a macro in `{}` holds {found:?}, which nothing here can read: move \
                         the call out of the macro",
                        function.name
                    )
                })
            })
            .collect()
    }

    fn idle_entries(
        &self,
        writers: &BTreeMap<&str, (BTreeSet<String>, BTreeSet<&str>)>,
    ) -> Vec<String> {
        self.passes_on
            .iter()
            .chain(self.no_app_file)
            .filter(|name| !writers.contains_key(*name))
            .map(|name| {
                format!("`{name}` of `other_writers.rs` makes no write call: remove its entry")
            })
            .collect()
    }

    fn dead_lines(
        &self,
        writers: &BTreeMap<&str, (BTreeSet<String>, BTreeSet<&str>)>,
    ) -> Vec<String> {
        let mut offences = Vec::new();
        for line in self.lines.iter().filter(|line| !line.is_the_pages()) {
            let idle: Vec<String> = line
                .writers()
                .filter(|writer| !writers.contains_key(writer.as_str()))
                .collect();
            if line.written_by.is_empty() || !idle.is_empty() {
                offences.push(format!(
                    "[R-PERS-1] nothing writes `{}` as its line in app-files.toml says: remove the \
                     line, or name its writers ({idle:?} makes no write call)",
                    shown(line)
                ));
            } else if let Some(name) = line.fixed_name()
                && !self.is_spelled(line, name)
            {
                offences.push(format!(
                    "[R-PERS-1] nothing writes `{}` as its line in app-files.toml says: no shipped \
                     code of its owner spells `{name}`",
                    shown(line)
                ));
            }
        }
        offences
    }

    /// Whether the owner's crate, or a constant its writers name, spells the file's name.
    fn is_spelled(&self, line: &Line, name: &str) -> bool {
        let owner_crate = line.owner.split("::").next().unwrap_or_default();
        let writers: BTreeSet<String> = line.writers().collect();
        // The log plugin adds the extension.
        let stem = (line.place == Place::Log).then(|| name.trim_end_matches(".log"));
        let spells = |text: &str| text.rsplit('/').next() == Some(name) || Some(text) == stem;
        self.functions.iter().any(|function| {
            (function.name.split("::").next() == Some(owner_crate)
                && function.texts.iter().any(|text| spells(text)))
                || (writers.contains(&function.name) && self.texts_of(function).any(spells))
        })
    }
}

/// The name of a data file `text` spells, by an ending the app's own files use.
fn file_name_in(text: &str) -> Option<&str> {
    const ENDINGS: [&str; 9] = [
        ".json",
        ".jsonl",
        ".lock",
        ".log",
        ".marker",
        ".safetensors",
        ".sqlite",
        ".toml",
        ".txt",
    ];
    let name = text.rsplit('/').next()?;
    let whole = !name.contains(|part: char| part.is_whitespace() || "{}*<>".contains(part));
    (whole
        && ENDINGS
            .iter()
            .any(|ending| name.len() > ending.len() && name.ends_with(ending)))
    .then_some(name)
}

/// A line's path as `docs/architecture/detail/persistence.md` writes it.
fn shown(line: &Line) -> String {
    match line.place {
        Place::Vault => format!(".ontology-atlas/{}", line.path),
        _ => line.path.clone(),
    }
}

/// T22: a line of a format of Atlas's own without its case, a case that is no test, and an allowance
/// nobody needs.
fn case_offences(
    lines: &[Line],
    allowed: &[(&str, &[&str])],
    tests: &BTreeSet<String>,
) -> Vec<String> {
    let mut waiting: BTreeSet<&str> = allowed
        .iter()
        .flat_map(|(_, paths)| *paths)
        .copied()
        .collect();
    let mut offences = Vec::new();
    for line in lines.iter().filter(|line| line.needs_a_newer_case()) {
        let path = shown(line);
        let kept = line.newer_case.as_ref().is_some_and(|case| {
            tests.contains(case)
                && (case == INDEX_CASE
                    || (case.starts_with("a_newer_") && case.ends_with("_is_kept_as_it_is")))
        });
        let allowance = waiting.remove(path.as_str());
        if !kept && (!allowance || line.newer_case.is_some()) {
            offences.push(format!(
                "[T22] `{path}` is a {}: a newer file is kept as it is; see persistence.md 2.1. Name its \
                 `a_newer_<file>_is_kept_as_it_is` test in `newer_case`",
                line.kind
            ));
        } else if kept && allowance {
            offences.push(format!(
                "[T22] `{path}` has its case: remove it from `NO_CASE_YET`"
            ));
        }
    }
    offences.extend(waiting.iter().map(|path| {
        format!("[T22] `{path}` of `NO_CASE_YET` is no line that needs a case: remove it")
    }));
    offences
}

/// The names of the tests in the crates the app ships that keep a newer file.
fn newer_build_tests(source: &ShippedSource) -> BTreeSet<String> {
    let mut found = BTreeSet::new();
    let mut folders: Vec<PathBuf> = source
        .crates
        .values()
        .flat_map(|folder| [folder.join("src"), folder.join("tests")])
        .collect();
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(&folder).into_iter().flatten().flatten() {
            let path = entry.path();
            if path.is_dir() {
                folders.push(path);
            } else if path.extension().is_some_and(|extension| extension == "rs") {
                found.extend(tests_in(&fs::read_to_string(&path).expect("a source file")));
            }
        }
    }
    found
}

fn tests_in(text: &str) -> impl Iterator<Item = String> {
    text.split("#[test]").skip(1).filter_map(|after| {
        let name = after.trim_start().strip_prefix("fn ")?.split('(').next()?;
        (name.starts_with("a_newer_") || name == INDEX_CASE).then(|| name.to_string())
    })
}

fn no_app_file() -> Vec<&'static str> {
    NO_APP_FILE.iter().map(|(function, _)| *function).collect()
}

fn report(offences: &[String]) {
    assert!(offences.is_empty(), "{}", offences.join("\n"));
}

#[test]
fn every_file_the_app_writes_has_a_line_in_app_files_toml() {
    let source = shipped_source::read(&workspace());
    assert!(
        source.files > FILES_AT_LEAST,
        "only {} files were read",
        source.files
    );
    let functions = write_calls::functions(&source.modules);
    let lines = file_list::read(&workspace().join("app-files.toml"));
    let inventory = Inventory {
        functions: &functions,
        lines: &lines,
        passes_on: &PASSES_ON,
        no_app_file: &no_app_file(),
    };
    let mut offences = inventory.offences();
    offences.extend(unclear_lines(&lines));
    offences.extend(case_offences(
        &lines,
        &NO_CASE_YET,
        &newer_build_tests(&source),
    ));
    report(&offences);
}

/// Lines that contradict each other or themselves.
fn unclear_lines(lines: &[Line]) -> Vec<String> {
    let mut seen = BTreeSet::new();
    let mut offences = Vec::new();
    for line in lines {
        let path = shown(line);
        if line.format_field.is_some() && line.format.is_none() {
            offences.push(format!(
                "[R-PERS-1] `{path}` spells a format it does not give"
            ));
        }
        if let Some(program) = &line.format_of
            && (program.is_empty() || line.format.is_some() || line.newer_case.is_some())
        {
            offences.push(format!(
                "[R-PERS-1] `{path}` has a format of Atlas's own or of `{program}`, not both"
            ));
        }
        if !seen.insert(path.clone()) {
            offences.push(format!(
                "[R-PERS-1] `{path}` has two lines: a file has one owner"
            ));
        }
    }
    offences
}

mod planted_cases {
    use super::*;

    const LISTED: &str = r#"
        [[file]]
        place = "app-data"
        path = "places.json"
        owner = "shop::places"
        written_by = ["save"]
        kind = "record"
    "#;
    const WRITTEN: &str = r#"
        const FILE: &str = "places.json";
        fn save(folder: &std::path::Path) { let _ = std::fs::write(folder.join(FILE), "{}"); }
    "#;

    fn offences(code: &str, list: &str, passes_on: &[&str]) -> Vec<String> {
        let functions = write_calls::functions(&shipped_source::planted("shop::places", code));
        let lines = file_list::parsed(list);
        Inventory {
            functions: &functions,
            lines: &lines,
            passes_on,
            no_app_file: &[],
        }
        .offences()
    }

    fn assert_one(offences: &[String], says: &[&str]) {
        assert_eq!(offences.len(), 1, "{offences:?}");
        for part in says {
            assert!(offences[0].contains(part), "{} lacks {part}", offences[0]);
        }
    }

    #[test]
    fn a_listed_file_and_its_writer_pass() {
        assert_eq!(offences(WRITTEN, LISTED, &[]), Vec::<String>::new());
    }

    #[test]
    fn a_write_call_in_any_spelling_needs_a_line() {
        let unlisted = [
            "fn cut(p: &std::path::Path) { let _ = std::fs::write(p, \"\"); }",
            "use std::fs as disk; fn cut(p: &std::path::Path) { let _ = disk::write(p, \"\"); }",
            "use std::fs::*; fn cut(p: &std::path::Path) { let _ = write(p, \"\"); }",
            "use std::fs::{self, File as Handle}; fn cut() { let _ = Handle::create(\"a\"); }",
            "fn cut(p: &std::path::Path) { p.iter().map(std::fs::File::create); }",
            "fn cut() { std::fs::OpenOptions::new().append(true).open(\"a\"); }",
            "fn cut() { std::fs::File::options().write(true).open(\"a\"); }",
            "fn cut(o: std::fs::OpenOptions) { o.create_new(true).open(\"a\"); }",
            "fn cut() { rusqlite::Connection::open(\"a\"); }",
            "#[cfg(windows)] fn cut() { std::fs::rename(\"a\", \"b\"); }",
            "struct S; impl S { fn cut(&self) { let c = || std::fs::rename(\"a\", \"b\"); } }",
            "fn cut() { fn inner() { std::fs::copy(\"a\", \"b\"); } }",
            "fn cut() { tempfile::NamedTempFile::new(); }",
        ];
        for call in unlisted {
            let found = offences(&format!("{WRITTEN}{call}"), LISTED, &[]);
            assert_one(&found, &[UNLISTED, "cut"]);
        }
    }

    #[test]
    fn what_does_not_ship_or_does_not_write_needs_no_line() {
        for call in [
            "#[cfg(test)] fn cut() { std::fs::write(\"a\", \"\"); }",
            "#[cfg(test)] mod tests { fn cut() { std::fs::write(\"a\", \"\"); } }",
            "#[cfg(feature = \"test-hooks\")] fn cut() { std::fs::write(\"a\", \"\"); }",
            "fn cut() { std::fs::read(\"a\"); }",
            "fn cut() { std::fs::OpenOptions::new().read(true).open(\"a\"); }",
            "fn cut(mut text: String) { text.truncate(1); }",
        ] {
            let found = offences(&format!("{WRITTEN}{call}"), LISTED, &[]);
            assert_eq!(found, Vec::<String>::new(), "{call}");
        }
    }

    #[test]
    fn a_write_in_a_macro_fails_since_no_parser_read_it() {
        let read = "fn cut() { assert!(std::fs::symlink_metadata(path).is_ok()); }";
        let found = offences(&format!("{WRITTEN}{read}"), LISTED, &[]);
        assert_eq!(found, Vec::<String>::new());
        let hidden = "fn cut() { retry! { std::fs::write(path, bytes) } }";
        assert_one(
            &offences(&format!("{WRITTEN}{hidden}"), LISTED, &[]),
            &[UNLISTED, "fs::write", "macro in `shop::places::cut`"],
        );
    }

    #[test]
    fn a_caller_of_a_function_that_passes_its_path_on_needs_a_line() {
        let code = format!(
            "{WRITTEN} fn put(p: &str) {{ std::fs::write(p, \"\"); }} fn cut() {{ put(\"a\"); }}"
        );
        assert_one(
            &offences(&code, LISTED, &["shop::places::put"]),
            &[UNLISTED, "`shop::places::cut`"],
        );
    }

    #[test]
    fn a_second_file_in_a_listed_writer_needs_a_line() {
        let code =
            r#"fn save() { std::fs::write("places.json", ""); std::fs::write("names.json", ""); }"#;
        assert_one(&offences(code, LISTED, &[]), &[UNLISTED, "`names.json`"]);
    }

    #[test]
    fn a_line_whose_file_nothing_writes_fails() {
        let silent = r#"const FILE: &str = "places.json"; fn save() {}"#;
        assert_one(
            &offences(silent, LISTED, &[]),
            &["nothing writes `places.json`", "shop::places::save"],
        );
        let renamed = r#"fn save() { std::fs::write("spots", ""); }"#;
        assert_one(
            &offences(renamed, LISTED, &[]),
            &["nothing writes `places.json`", "spells"],
        );
    }

    #[test]
    fn an_entry_beside_the_list_that_writes_nothing_fails() {
        assert_one(
            &offences(WRITTEN, LISTED, &["shop::places::gone"]),
            &["`shop::places::gone`", "remove its entry"],
        );
    }

    #[test]
    fn a_line_keeps_a_newer_file_by_a_test_or_a_named_allowance() {
        let line = file_list::parsed(LISTED);
        let named = file_list::parsed(&format!(
            "{LISTED}\nnewer_case = \"a_newer_places_file_is_kept_as_it_is\""
        ));
        let tests = BTreeSet::from(["a_newer_places_file_is_kept_as_it_is".to_string()]);
        let waits: [(&str, &[&str]); 1] = [("S10", &["places.json"])];
        let missing = "[T22] `places.json` is a record: a newer file is kept as it is; see \
                       persistence.md 2.1";
        assert_one(&case_offences(&line, &[], &tests), &[missing]);
        assert_one(&case_offences(&named, &[], &BTreeSet::new()), &[missing]);
        assert_eq!(case_offences(&named, &[], &tests), Vec::<String>::new());
        assert_eq!(case_offences(&line, &waits, &tests), Vec::<String>::new());
        assert_one(&case_offences(&named, &waits, &tests), &["has its case"]);
        assert_one(
            &case_offences(&[], &waits, &tests),
            &["is no line that needs a case"],
        );
    }

    #[test]
    fn another_programs_format_is_named_and_is_its_only_format() {
        let of_another = |rest: &str| file_list::parsed(&format!("{LISTED}\n{rest}"));
        let marked = of_another("format_of = \"Git\"");
        assert_eq!(
            case_offences(&marked, &[], &BTreeSet::new()),
            Vec::<String>::new()
        );
        assert_eq!(unclear_lines(&marked), Vec::<String>::new());
        for contradiction in [
            "format_of = \"\"",
            "format_of = \"Git\"\nformat = 1",
            "format_of = \"Git\"\nnewer_case = \"a_newer_places_file_is_kept_as_it_is\"",
        ] {
            assert_one(&unclear_lines(&of_another(contradiction)), &["not both"]);
        }
        let twice = [marked.clone(), marked].concat();
        assert_one(&unclear_lines(&twice), &["has two lines"]);
        assert_one(
            &unclear_lines(&of_another("format_field = \"v\"")),
            &["spells a format"],
        );
    }
}
