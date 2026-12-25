//! The crate's `unsafe` stays in `app_shell/system_calls/` on every host, that of `machine-calls` in its
//! `macos` and `windows` modules and that of each crate cut from the app in its `system_calls`.
//! `#![deny(unsafe_code)]` in `lib.rs` is the compiler's half, but an inner `allow` reopens it, and code under
//! `cfg(windows)` or `target_os = "linux"` is only compiled, so only linted, on its own lane.
//! These tests read every `.rs` file under `src/`, whatever its `cfg`: the lint level is named
//! only where the crate sets it, and the keyword appears only in that folder.

use std::path::{Path, PathBuf};

use crate::area_crates::area_crates;

const OF_THE_APP: &str = "app_shell/system_calls/";
/// Of each crate cut from the app.
const CONFINED_FOLDER: &str = "system_calls/";

/// The source with comments and string, byte-string, raw-string and character literals turned
/// into spaces, so only real tokens remain. Line breaks are kept, so lines still count.
fn code_only(source: &str) -> String {
    let text: Vec<char> = source.chars().collect();
    let mut code = String::with_capacity(source.len());
    let mut at = 0;
    while at < text.len() {
        let end = literal_or_comment_end(&text, at);
        if let Some(end) = end {
            for &character in &text[at..end] {
                code.push(if character == '\n' { '\n' } else { ' ' });
            }
            at = end;
        } else {
            code.push(text[at]);
            at += 1;
        }
    }
    code
}

/// Where the comment or literal starting at `at` ends, or `None` when none starts there.
fn literal_or_comment_end(text: &[char], at: usize) -> Option<usize> {
    let next = |offset: usize| text.get(at + offset).copied();
    match (next(0)?, next(1)) {
        ('/', Some('/')) => Some(
            (at..text.len())
                .find(|&index| text[index] == '\n')
                .unwrap_or(text.len()),
        ),
        ('/', Some('*')) => {
            let mut depth = 0usize;
            let mut index = at;
            while index < text.len() {
                match (text[index], text.get(index + 1).copied()) {
                    ('/', Some('*')) => {
                        depth += 1;
                        index += 2;
                    }
                    ('*', Some('/')) => {
                        depth -= 1;
                        index += 2;
                        if depth == 0 {
                            return Some(index);
                        }
                    }
                    _ => index += 1,
                }
            }
            Some(text.len())
        }
        ('r', Some('#' | '"')) => {
            let hashes = text[at + 1..]
                .iter()
                .take_while(|&&character| character == '#')
                .count();
            if text.get(at + 1 + hashes) != Some(&'"') {
                return None;
            }
            let mut index = at + 2 + hashes;
            while index < text.len() {
                if text[index] == '"'
                    && (1..=hashes).all(|offset| text.get(index + offset) == Some(&'#'))
                {
                    return Some(index + 1 + hashes);
                }
                index += 1;
            }
            Some(text.len())
        }
        ('"', _) => {
            let mut index = at + 1;
            while index < text.len() {
                match text[index] {
                    '\\' => index += 2,
                    '"' => return Some(index + 1),
                    _ => index += 1,
                }
            }
            Some(text.len())
        }
        // A character literal; a lifetime or a label (`'a`) is code.
        ('\'', Some('\\')) => (at + 3..text.len())
            .find(|&index| text[index] == '\'')
            .map(|index| index + 1),
        ('\'', Some(_)) if next(2) == Some('\'') => Some(at + 3),
        _ => None,
    }
}

/// Each word of the code (a keyword or an identifier) with its line, from 1.
fn words(code: &str) -> Vec<(usize, String)> {
    let mut found = Vec::new();
    for (line, text) in code.lines().enumerate() {
        let mut word = String::new();
        for character in text.chars().chain([' ']) {
            if character.is_alphanumeric() || character == '_' {
                word.push(character);
            } else if !word.is_empty() {
                found.push((line + 1, std::mem::take(&mut word)));
            }
        }
    }
    found
}

fn rust_files(folder: &Path, into: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            rust_files(&path, into);
        } else if path.extension().is_some_and(|extension| extension == "rs") {
            into.push(path);
        }
    }
}

fn crate_sources() -> Vec<(String, String)> {
    sources_under("src")
}

/// Every `.rs` file of `folder` as its path below it with `/` between names, and its code.
fn sources_under(folder: &str) -> Vec<(String, String)> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join(folder);
    let mut files = Vec::new();
    rust_files(&root, &mut files);
    files.sort();
    files
        .into_iter()
        .map(|path| {
            let name = path
                .strip_prefix(&root)
                .unwrap()
                .components()
                .map(|part| part.as_os_str().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join("/");
            (name, code_only(&std::fs::read_to_string(&path).unwrap()))
        })
        .collect()
}

/// `file:line` of each place `word` is written as code.
fn sites(sources: &[(String, String)], word: &str) -> Vec<String> {
    sources
        .iter()
        .flat_map(|(name, code)| {
            words(code)
                .into_iter()
                .filter(|(_, found)| found == word)
                .map(move |(line, _)| format!("{name}:{line}"))
        })
        .collect()
}

fn without_spaces(code: &str) -> String {
    code.chars()
        .filter(|character| !character.is_whitespace())
        .collect()
}

#[test]
fn the_reader_sees_code_and_skips_comments_and_literals() {
    let keyword = "unsafe";
    let real = "let x = unsafe { f() };\nunsafe fn g() {}\n#[unsafe(no_mangle)]\nunsafe_code";
    assert_eq!(
        sites(&[("real".into(), code_only(real))], keyword),
        ["real:1", "real:2", "real:3"]
    );
    let hidden = r##"// unsafe { f() }
let s = "unsafe \" unsafe";
/* outer /* unsafe */ unsafe */
let r = r#"unsafe " unsafe"#;
let b = br"unsafe";
let c = '"'; let q = '\''; let u = '\u{1F600}';
fn f<'a>(x: &'a str) -> &'a str { x } // unsafe"##;
    let code = code_only(hidden);
    assert!(sites(&[("hidden".into(), code.clone())], keyword).is_empty());
    let last_line: Vec<String> = words(&code)
        .into_iter()
        .filter(|(line, _)| *line == 7)
        .map(|(_, word)| word)
        .collect();
    assert_eq!(
        last_line,
        ["fn", "f", "a", "x", "a", "str", "a", "str", "x"]
    );
}

/// `lib.rs` denies the lint for the crate and `app_shell/mod.rs` allows it on `mod system_calls` alone; `main.rs`
/// forbids it. Naming it anywhere else, an `allow` above any item, reopens the crate.
#[test]
fn the_unsafe_code_lint_is_set_only_where_the_crate_confines_it() {
    let sources = crate_sources();
    let code_of = |name: &str| {
        let (_, code) = sources.iter().find(|(file, _)| file == name).unwrap();
        without_spaces(code)
    };
    assert!(code_of("lib.rs").contains("#![deny(unsafe_code)]"));
    assert!(
        code_of("app_shell/mod.rs").contains("#[allow(unsafe_code)]pub(crate)modsystem_calls;")
    );
    assert!(code_of("main.rs").contains("#![forbid(unsafe_code)]"));
    let named: Vec<String> = sites(&sources, "unsafe_code")
        .into_iter()
        .map(|site| site.split(':').next().unwrap().to_string())
        .collect();
    assert_eq!(named, ["app_shell/mod.rs", "lib.rs", "main.rs"]);
}

#[test]
fn unsafe_code_is_written_only_under_system_calls() {
    let sources = crate_sources();
    let all = sites(&sources, "unsafe");
    let (inside, outside): (Vec<String>, Vec<String>) = all
        .into_iter()
        .partition(|site| site.starts_with(OF_THE_APP));
    assert!(!inside.is_empty(), "the confined folder is read");
    assert!(
        outside.is_empty(),
        "[R-DOC-4] unsafe code outside {OF_THE_APP}: {outside:?}"
    );
}

#[test]
fn machine_calls_writes_unsafe_code_only_in_its_two_system_modules() {
    let sources = sources_under("crates/machine-calls/src");
    let is_confined = |file: &str| {
        ["macos.rs", "windows.rs"].contains(&file)
            || ["macos/", "windows/"]
                .iter()
                .any(|folder| file.starts_with(folder))
    };
    let (_, root) = sources.iter().find(|(file, _)| file == "lib.rs").unwrap();
    let root = without_spaces(root);
    assert!(root.contains("#![deny(unsafe_code)]"), "[R-DOC-4]");
    assert!(root.contains("#[allow(unsafe_code)]pubmodmacos;"));
    assert!(root.contains("#[allow(unsafe_code)]modwindows;"));
    let file_of = |site: &String| site.split(':').next().unwrap().to_string();
    let levels: Vec<String> = sites(&sources, "unsafe_code").iter().map(file_of).collect();
    assert_eq!(levels, ["lib.rs"; 3], "[R-DOC-4] a module reopens the lint");
    let written: Vec<String> = sites(&sources, "unsafe").iter().map(file_of).collect();
    assert!(
        written.iter().any(|file| is_confined(file)),
        "the files are read"
    );
    let outside: Vec<&String> = written.iter().filter(|file| !is_confined(file)).collect();
    assert!(
        outside.is_empty(),
        "[R-DOC-4] unsafe code outside machine-calls' system modules: {outside:?}"
    );
}

#[test]
fn model_calls_writes_unsafe_code_only_in_its_system_calls() {
    writes_unsafe_code_only_in_its_system_calls("model-calls");
}

/// One without a `system_calls` module writes none.
#[test]
fn each_crate_cut_from_the_app_writes_unsafe_code_only_in_its_system_calls() {
    for (name, _) in area_crates() {
        let sources = sources_under(&format!("crates/{name}/src"));
        if sources
            .iter()
            .any(|(file, _)| file.starts_with("system_calls"))
        {
            writes_unsafe_code_only_in_its_system_calls(&name);
            continue;
        }
        let (_, root) = sources.iter().find(|(file, _)| file == "lib.rs").unwrap();
        let denied = without_spaces(root).contains("#![deny(unsafe_code)]");
        assert!(denied, "[R-DOC-4] {name} denies unsafe code");
        let levels = sites(&sources, "unsafe_code");
        assert_eq!(levels.len(), 1, "[R-DOC-4] {name}: {levels:?}");
        let written = sites(&sources, "unsafe");
        assert!(written.is_empty(), "[R-DOC-4] {name}: {written:?}");
    }
}

fn writes_unsafe_code_only_in_its_system_calls(name: &str) {
    let sources = sources_under(&format!("crates/{name}/src"));
    let (_, root) = sources.iter().find(|(file, _)| file == "lib.rs").unwrap();
    let root = without_spaces(root);
    assert!(root.contains("#![deny(unsafe_code)]"), "[R-DOC-4]");
    let (before, opened) = root.split_once("expect(unsafe_code,").expect("[R-DOC-4]");
    let (_, attribute) = before.rsplit_once("#[").expect("[R-DOC-4]");
    assert!(
        attribute.is_empty() || attribute.starts_with("cfg_attr("),
        "[R-DOC-4] the lint is opened by `{attribute}`"
    );
    let (_, module) = opened.split_once(")]").unwrap();
    assert!(module.starts_with("modsystem_calls;"), "[R-DOC-4]");
    let file_of = |site: &String| site.split(':').next().unwrap().to_string();
    let levels: Vec<String> = sites(&sources, "unsafe_code").iter().map(file_of).collect();
    assert_eq!(levels, ["lib.rs"; 2], "[R-DOC-4] a module reopens the lint");
    let (inside, outside): (Vec<String>, Vec<String>) =
        sites(&sources, "unsafe").into_iter().partition(|site| {
            site.starts_with(CONFINED_FOLDER) || site.starts_with("system_calls.rs:")
        });
    assert!(!inside.is_empty(), "{name}: the confined module is read");
    assert!(
        outside.is_empty(),
        "[R-DOC-4] unsafe code outside {name}'s `system_calls`: {outside:?}"
    );
}

/// A write to the environment is sound only where nothing else reads it at that moment, which
/// its callers' place shows: startup in `lib.rs` before Tauri starts a thread, the test index
/// folder's `OnceLock`. Only the writers' own file is exempt, not the whole confined folder.
#[test]
fn each_environment_write_is_called_only_from_its_one_place() {
    const WRITERS_FILE: &str = "app_shell/system_calls/environment.rs";
    let sources = crate_sources();
    let callers_of = |writer: &str| -> Vec<(String, usize)> {
        sites(&sources, writer)
            .into_iter()
            .filter(|site| !site.starts_with(WRITERS_FILE))
            .map(|site| {
                let (file, line) = site.rsplit_once(':').unwrap();
                (file.to_string(), line.parse().unwrap())
            })
            .collect()
    };

    let startup = callers_of("set_before_any_thread");
    let (_, lib) = sources
        .iter()
        .find(|(name, _)| name == "lib.rs")
        .expect("lib.rs is read");
    let first_thread_line = lib
        .lines()
        .position(|line| without_spaces(line).contains("tauri::Builder::default()"))
        .map(|index| index + 1)
        .expect("lib.rs builds Tauri");
    assert_eq!(
        startup.len(),
        2,
        "[R-TEST-8] PATH and the Linux renderer flag: {startup:?}"
    );
    assert!(
        startup
            .iter()
            .all(|(file, line)| file == "lib.rs" && *line < first_thread_line),
        "[R-TEST-8] set_before_any_thread runs in lib.rs before line {first_thread_line}: {startup:?}"
    );

    let removed = callers_of("remove_before_any_thread");
    assert!(
        matches!(&removed[..], [(file, line)] if file == "lib.rs" && *line < first_thread_line),
        "[R-TEST-8] remove_before_any_thread runs once in lib.rs before line {first_thread_line}: {removed:?}"
    );

    let tests = sources_under("crates/test-folder/src");
    let [(_, root)] = &tests[..] else {
        panic!("test-folder is one file")
    };
    assert!(
        !root.contains("pub fn set_test_index_folder"),
        "[R-TEST-8] only the lock of `index_root` sets the index folder"
    );
    let (_, locked) = root.split_once("ROOT.get_or_init(").unwrap();
    let (locked, _) = locked.split_once("})").unwrap();
    let named = sites(&tests, "set_test_index_folder");
    assert!(
        named.len() == 2 && locked.contains("set_test_index_folder("),
        "[R-TEST-8] set_test_index_folder: {named:?}"
    );
}

/// What `Info.plist` sets for the app's own process must not reach git, a hook, npm or an agent:
/// `run()` takes each variable out of the environment before anything can start a program.
#[test]
fn every_variable_the_bundle_sets_is_taken_out_at_startup() {
    let crate_root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let plist = std::fs::read_to_string(crate_root.join("Info.plist")).unwrap();
    let (_, set) = plist.split_once("<key>LSEnvironment</key>").unwrap();
    let (set, _) = set.split_once("</dict>").unwrap();
    let names: Vec<&str> = set
        .split("<key>")
        .skip(1)
        .filter_map(|rest| rest.split_once("</key>"))
        .map(|(name, _)| name)
        .collect();
    assert_eq!(names, [crate::MALLOC_LARGE_CACHE_ENV]);
    let lib = std::fs::read_to_string(crate_root.join("src/lib.rs")).unwrap();
    let (_, run) = lib.split_once("pub fn run() {").unwrap();
    let removed = run
        .find("environment::remove_before_any_thread(MALLOC_LARGE_CACHE_ENV)")
        .expect("run() takes the variable out");
    assert!(removed < run.find("set_before_any_thread").unwrap());
}
