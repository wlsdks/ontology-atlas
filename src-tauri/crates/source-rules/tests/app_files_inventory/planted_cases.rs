//! Each rule of the inventory against a case that breaks it.

use std::collections::BTreeSet;

use crate::{
    Inventory, UNLISTED, file_list, line_claims, newer_cases, shipped_source, write_calls,
};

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

/// The lists of `other_writers.rs`, as one case plants them.
#[derive(Default)]
struct Beside<'a> {
    passes_on: &'a [&'a str],
    no_app_file: &'a [&'a str],
    named_only: &'a [(&'a str, &'a str)],
}

fn found_in(code: &str, list: &str, beside: &Beside<'_>) -> Vec<String> {
    let functions = write_calls::functions(&shipped_source::planted("shop::places", code));
    Inventory {
        functions: &functions,
        lines: &file_list::parsed(list),
        passes_on: beside.passes_on,
        no_app_file: beside.no_app_file,
        named_only: beside.named_only,
    }
    .offences()
}

fn offences(code: &str, list: &str, passes_on: &[&str]) -> Vec<String> {
    let beside = Beside {
        passes_on,
        ..Beside::default()
    };
    found_in(code, list, &beside)
}

fn nothing() -> Vec<String> {
    Vec::new()
}

fn assert_one(offences: &[String], says: &[&str]) {
    assert_eq!(offences.len(), 1, "{offences:?}");
    for part in says {
        assert!(offences[0].contains(part), "{} lacks {part}", offences[0]);
    }
}

#[test]
fn a_listed_file_and_its_writer_pass() {
    assert_eq!(offences(WRITTEN, LISTED, &[]), nothing());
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
        "fn cut(yes: bool) { let mut o = std::fs::OpenOptions::new(); o.write(yes); o.open(\"a\"); }",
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
        "fn cut(p: &str, seen: &std::sync::RwLock<u8>) { std::fs::OpenOptions::new().read(true).open(p); *seen.write().unwrap() = 1; }",
        "fn cut(p: &str, a: &mut Vec<u8>, b: &mut Vec<u8>) { a.append(b); std::fs::OpenOptions::new().read(true).open(p); }",
        "fn cut(p: &str) { let mut a = Vec::new(); a.append(&mut vec![1]); std::fs::OpenOptions::new().read(true).write(false).open(p); }",
        "#[cfg(test)] fn cut() { std::fs::write(\"a\", \"\"); }",
        "#[cfg(test)] mod tests { fn cut() { std::fs::write(\"a\", \"\"); } }",
        "#[cfg(feature = \"test-hooks\")] fn cut() { std::fs::write(\"a\", \"\"); }",
        "fn cut() { std::fs::read(\"a\"); }",
        "fn cut() { std::fs::OpenOptions::new().read(true).open(\"a\"); }",
        "fn cut(mut text: String) { text.truncate(1); }",
    ] {
        let found = offences(&format!("{WRITTEN}{call}"), LISTED, &[]);
        assert_eq!(found, nothing(), "{call}");
    }
}

#[test]
fn a_write_in_a_macro_fails_since_no_parser_read_it() {
    let read = "fn cut() { assert!(std::fs::symlink_metadata(path).is_ok()); }";
    let found = offences(&format!("{WRITTEN}{read}"), LISTED, &[]);
    assert_eq!(found, nothing());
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
    assert_one(&newer_cases::offences(&line, &[], &tests), &[missing]);
    assert_one(
        &newer_cases::offences(&named, &[], &BTreeSet::new()),
        &[missing],
    );
    assert_eq!(newer_cases::offences(&named, &[], &tests), nothing());
    assert_eq!(newer_cases::offences(&line, &waits, &tests), nothing());
    assert_one(
        &newer_cases::offences(&named, &waits, &tests),
        &["has its case"],
    );
    assert_one(
        &newer_cases::offences(&[], &waits, &tests),
        &["is no line that needs a case"],
    );
}

#[test]
fn another_programs_format_is_named_and_is_its_only_format() {
    let of_another = |rest: &str| file_list::parsed(&format!("{LISTED}\n{rest}"));
    let marked = of_another("format_of = \"Git\"");
    assert_eq!(
        newer_cases::offences(&marked, &[], &BTreeSet::new()),
        nothing()
    );
    assert_eq!(line_claims::unclear(&marked), nothing());
    for contradiction in [
        "format_of = \"Git\"\nformat = 1",
        "format_of = \"Git\"\nnewer_case = \"a_newer_places_file_is_kept_as_it_is\"",
    ] {
        assert_one(
            &line_claims::unclear(&of_another(contradiction)),
            &["not both"],
        );
    }
    let twice = [marked.clone(), marked].concat();
    assert_one(&line_claims::unclear(&twice), &["has two lines"]);
    assert_one(
        &line_claims::unclear(&of_another("format_field = \"v\"")),
        &["spells a format"],
    );
}

/// A function of another file is a helper by its whole name, and one that only shares its name is
/// none.
const HELPERS: &str = r#"
    struct Log;
    impl Log { fn append_line(&self, line: &str) { std::fs::write("a", line); } }
    fn put(path: &str) { std::fs::write(path, ""); }
"#;
const HELPER_NAMES: [&str; 2] = ["shop::places::Log::append_line", "shop::places::put"];

#[test]
fn a_function_that_shares_a_helpers_name_is_not_the_helper() {
    for call in [
        "struct Lines(String); impl Lines { fn append_line(&mut self, line: &str) { self.0.push_str(line); } } fn cut(lines: &mut Lines) { lines.append_line(\"x\"); }",
        "struct Lines(String); impl Lines { fn append_line(&mut self, line: &str) { self.0.push_str(line); } fn cut(&mut self) { self.append_line(\"x\"); } }",
        "struct Lines(String); impl Lines { fn new() -> Self { Lines(String::new()) } fn append_line(&mut self, line: &str) {} } fn cut() { let mut lines = Lines::new(); lines.append_line(\"x\"); }",
        "mod shown { use super::*; fn put(out: &mut Vec<u8>) { out.push(1); } fn cut(out: &mut Vec<u8>) { put(out); } }",
    ] {
        let found = offences(&format!("{WRITTEN}{HELPERS}{call}"), LISTED, &HELPER_NAMES);
        assert_eq!(found, nothing(), "{call}");
    }
}

#[test]
fn a_call_that_may_be_the_helpers_counts() {
    for call in [
        "fn cut(log: &Log) { log.append_line(\"x\"); }",
        "struct S { log: Log } impl S { fn cut(&self) { self.log.append_line(\"x\"); } }",
        "struct Lines; impl Lines { fn append_line(&self, line: &str) {} } fn cut() { let log = open(); log.append_line(\"x\"); }",
        "mod shown { use super::*; fn cut() { put(\"x\"); } }",
    ] {
        let found = offences(&format!("{WRITTEN}{HELPERS}{call}"), LISTED, &HELPER_NAMES);
        assert_one(&found, &[UNLISTED, "cut", "PASSES_ON", "NO_APP_FILE"]);
    }
}

#[test]
fn what_a_message_says_is_no_call() {
    for call in [
        r#"fn cut(error: &str) { log::warn!("fs::rename failed: {error}"); }"#,
        r#"fn cut(error: &str) { log::warn!("\"OpenOptions\" refused it: {error}"); }"#,
        "fn cut() { log::warn!(r#\"tempfile::NamedTempFile said \"no\"\"#, '\"'); }",
    ] {
        let found = offences(&format!("{WRITTEN}{call}"), LISTED, &[]);
        assert_eq!(found, nothing(), "{call}");
    }
    let after_a_message = r#"fn cut() { retry!("\"", { std::fs::write(path, bytes) }); }"#;
    assert_one(
        &offences(&format!("{WRITTEN}{after_a_message}"), LISTED, &[]),
        &["fs::write", "macro in `shop::places::cut`"],
    );
}

#[test]
fn a_second_name_in_a_listed_writer_needs_a_line_whatever_its_ending() {
    let two = format!(
        "{LISTED}{}",
        LISTED.replace("places", "names").replace("save", "keep")
    );
    let keep = r#"fn keep() { std::fs::write("names.json", ""); }"#;
    for (write, name) in [
        (r#"std::fs::write("names.json", "");"#, "names.json"),
        (
            r#"std::fs::write(folder.with_file_name("names-backup"), "");"#,
            "names-backup",
        ),
        (
            r#"let to = folder.with_file_name("names-backup"); std::fs::write(&to, "");"#,
            "names-backup",
        ),
        (
            r#"std::fs::write(&folder.join("names-backup"), "");"#,
            "names-backup",
        ),
        (r#"std::fs::write(folder.join(SPARE), "");"#, "names-backup"),
        (
            r#"std::fs::File::options().append(true).open(folder.join("names-backup"));"#,
            "names-backup",
        ),
    ] {
        let code = format!(
            r#"const SPARE: &str = "names-backup"; {keep}
               fn save(folder: &std::path::Path) {{ std::fs::write("places.json", ""); {write} }}"#
        );
        // `names.json` has a line, whose writer is another function.
        let list = two.replace("shop::names", "shop::places");
        assert_one(
            &offences(&code, &list, &[]),
            &[UNLISTED, &format!("names `{name}`"), "NAMED_ONLY"],
        );
    }
}

#[test]
fn a_writer_of_another_crate_is_seen_through_the_root_that_lends_it() {
    let called = "fn cut(p: &std::path::Path) { crate::doors::put(p); }";
    let found = |root: &str| {
        let mut modules = shipped_source::planted("shop", root);
        modules.extend(shipped_source::planted("shop::places", called));
        let writer = "pub fn put(p: &std::path::Path) { let _ = std::fs::write(p, \"\"); }";
        modules.extend(shipped_source::planted("held::doors", writer));
        let functions = write_calls::functions(&modules);
        Inventory {
            functions: &functions,
            lines: &file_list::parsed(LISTED),
            passes_on: &["held::doors::put"],
            no_app_file: &[],
            named_only: &[],
        }
        .offences()
    };
    let unseen = found("");
    let seen = found("use ::held::doors;");
    let says = |offences: &[String]| {
        offences
            .iter()
            .any(|said| said.contains(UNLISTED) && said.contains("`shop::places::cut`"))
    };
    assert!(says(&seen), "{seen:?}");
    assert!(!says(&unseen), "{unseen:?}");
}

#[test]
fn a_writer_is_seen_through_the_two_roots_that_lend_it() {
    let mut modules = shipped_source::planted("shop", "use held as store;");
    let called = "use crate::store::put; fn cut(p: &std::path::Path) { put(p); }";
    modules.extend(shipped_source::planted("shop::places", called));
    modules.extend(shipped_source::planted("held", "pub use doors::put;"));
    let writer = "pub fn put(p: &std::path::Path) { let _ = std::fs::write(p, \"\"); }";
    modules.extend(shipped_source::planted("held::doors", writer));
    let functions = write_calls::functions(&modules);
    let offences = Inventory {
        functions: &functions,
        lines: &file_list::parsed(LISTED),
        passes_on: &["held::doors::put"],
        no_app_file: &[],
        named_only: &[],
    }
    .offences();
    let is_seen = |said: &String| said.contains(UNLISTED) && said.contains("`shop::places::cut`");
    assert!(offences.iter().any(is_seen), "{offences:?}");
}

#[test]
fn a_file_name_in_a_writer_without_a_line_needs_one() {
    let code = format!(
        r#"{WRITTEN} fn put(p: &str) {{ std::fs::write(p, ""); std::fs::write("last.json", ""); }}"#
    );
    for beside in [
        Beside {
            passes_on: &["shop::places::put"],
            ..Beside::default()
        },
        Beside {
            no_app_file: &["shop::places::put"],
            ..Beside::default()
        },
    ] {
        assert_one(
            &found_in(&code, LISTED, &beside),
            &[UNLISTED, "`shop::places::put` names `last.json`"],
        );
    }
}

#[test]
fn a_writer_that_only_reads_a_name_says_so() {
    let reads = r#"fn save(folder: &std::path::Path) {
        std::fs::read(folder.with_file_name("package.json"));
        std::fs::write("places.json", "");
    }"#;
    let said = Beside {
        named_only: &[("shop::places::save", "package.json")],
        ..Beside::default()
    };
    assert_one(
        &offences(reads, LISTED, &[]),
        &["names `package.json`", "NAMED_ONLY"],
    );
    assert_eq!(found_in(reads, LISTED, &said), nothing());
    assert_one(
        &found_in(WRITTEN, LISTED, &said),
        &["no longer writes a file and names `package.json`"],
    );
}

#[test]
fn a_writer_of_another_module_is_named_whole() {
    let list = format!("{LISTED}also_written_by = [\"shop::places::tidy\", \"src/a/places.ts\"]");
    let code = format!(r#"{WRITTEN} fn tidy() {{ std::fs::write("places.json", ""); }}"#);
    assert_eq!(offences(&code, &list, &[]), nothing());
    assert_one(
        &offences(WRITTEN, &list, &[]),
        &["nothing writes `places.json`", "shop::places::tidy"],
    );
}

#[test]
fn a_case_is_a_test_that_runs() {
    let case = "fn a_newer_places_file_is_kept_as_it_is() { assert!(true); }";
    for (marks, runs) in [
        ("#[test]", true),
        ("#[test] #[cfg(unix)]", true),
        ("#[cfg(unix)] /// Why. \n #[test]", true),
        ("", false),
        ("// #[test]\n", false),
        ("#[ignore] #[test]", false),
        ("#[test] #[ignore = \"slow\"]", false),
    ] {
        let found = newer_cases::tests_in(&format!("mod tests {{ {marks} {case} }}"));
        assert_eq!(!found.is_empty(), runs, "{marks}");
    }
    let empty = newer_cases::tests_in("#[test] fn a_newer_places_file_is_kept_as_it_is() {}");
    assert!(empty.is_empty());
}

#[test]
fn the_allowance_only_shrinks() {
    let left = newer_cases::NO_CASE_YET.map(|(slice, paths)| (slice, paths.len()));
    assert_eq!(
        left,
        [("S22", 2)],
        "[T22] NO_CASE_YET may only shrink: write the case of a new file, and lower the count here \
         in the change that removes an entry"
    );
}

#[test]
fn one_case_for_two_files_names_the_module_that_reads_both() {
    let line = |path: &str, rest: &str| {
        format!(
            "{}newer_case = \"a_newer_places_file_is_kept_as_it_is\"\n{rest}\n",
            LISTED.replace("places.json", path)
        )
    };
    let reader = "told_apart_by = \"shop::places\"";
    let modules = BTreeSet::from(["shop::places", "shop"]);
    let shared = |first: &str, second: &str| {
        let lines = file_list::parsed(&format!(
            "{}{}",
            line("a.json", first),
            line("b.json", second)
        ));
        line_claims::shared_cases(&lines, &modules)
    };
    assert_eq!(shared(reader, reader), nothing());
    let gone = "told_apart_by = \"shop::gone\"";
    let other = "told_apart_by = \"shop\"";
    for (first, second) in [("", ""), (reader, ""), (reader, other), (gone, gone)] {
        assert_one(
            &shared(first, second),
            &["[T22]", "share the case", "a.json", "b.json"],
        );
    }
    let alone = file_list::parsed(&line("a.json", reader));
    assert_one(
        &line_claims::shared_cases(&alone, &modules),
        &["has its case to itself"],
    );
}

#[test]
fn what_the_person_allowed_stays_in_app_data() {
    let line = |path: &str, rest: &str| {
        format!(
            "[[file]]\nplace = \"app-data\"\npath = \"{path}\"\nowner = \"shop::places\"\nkind = \"record\"\n{rest}\n"
        )
    };
    let kept = [
        "granted-source-roots.json",
        "granted-vault-roots.json",
        "hand/turned-off",
        "harness-improve/settings.json",
        "build-output-rule.json",
        "git-accepted-keys.json",
        "git-auto-pull.json",
        "github-follow.json",
        "load-read.json",
        "project-settings.json",
        "rule-versions/versions.json",
        "session-list.json",
    ]
    .map(|path| line(path, "consent = true"))
    .concat();
    let consent = |list: &str| line_claims::consent(&file_list::parsed(list));
    assert_eq!(consent(&kept), nothing());
    for changed in [
        kept.replacen("consent = true", "", 1),
        kept.replacen("app-data", "cache", 1),
        kept.replacen(
            "consent = true",
            "consent = true\nbase = \"app_config_dir\"",
            1,
        ),
        kept.replacen("granted-source-roots", "granted-source-root", 1)
            .replacen("consent = true", "", 1),
    ] {
        assert_one(
            &consent(&changed),
            &["`granted-source-roots.json` holds what the person allowed"],
        );
    }
    let fourth = format!("{kept}{}", line("allowed.json", "consent = true"));
    assert_one(&consent(&fourth), &["`allowed.json`", "add it to CONSENT"]);
}

#[test]
fn a_program_no_review_named_has_no_format_here() {
    for program in ["", "JSON", "git"] {
        let line = file_list::parsed(&format!("{LISTED}format_of = \"{program}\""));
        assert_one(
            &line_claims::unclear(&line),
            &["OTHER_FORMATS", "newer_case"],
        );
    }
}

#[test]
fn a_log_says_its_cap() {
    let log = |rest: &str| {
        file_list::parsed(&format!(
            "{}{rest}",
            LISTED.replace("\"record\"", "\"log\"")
        ))
    };
    assert_one(
        &line_claims::uncapped(&log(""), &[]),
        &["[R-PERS-10] `places.json` grows with no cap"],
    );
    assert_eq!(
        line_claims::uncapped(&log("cap = \"1 MiB\""), &[]),
        nothing()
    );
    assert_eq!(line_claims::uncapped(&log(""), &["places.json"]), nothing());
    assert_one(
        &line_claims::uncapped(&log("cap = \"1 MiB\""), &["places.json"]),
        &["no log without a cap"],
    );
}
