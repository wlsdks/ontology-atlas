//! The guard on the keychain seam. It reads every string literal of the app crate's Rust
//! source, comments skipped and escapes decoded, and finds the `security` program's name or one
//! of its keychain verbs wherever a literal holds it, one running over several lines included.
//! It cannot see a name assembled by a macro (`concat!`, `stringify!`, `format!`) or at run
//! time, or read from outside the source (`env!`, `include_str!`, a file).

use std::collections::HashSet;
use std::path::{Path, PathBuf};

/// The one file that may spell the program and its verbs, relative to the crate.
const THE_ONE_PLACE: &str = "src/acp/isolation/keychain.rs";

/// The attribute that leaves the program's name out of every test build.
const NOT_IN_A_TEST_BUILD: &str = r#"#[cfg(all(target_os = "macos", not(test)))]"#;

/// The program's name, in two pieces so that this file holds no literal the scan would flag.
const PROGRAM: &str = concat!("secu", "rity");

#[expect(
    clippy::maybe_infinite_iter,
    reason = "take_while stops at the first character that is not a hash"
)]
/// Each string literal in `source`: the 1-based line it starts on and its text between the
/// quotes, escapes decoded. Comments are skipped and a char literal is read whole, so neither
/// `// "x"` nor `'"'` opens a string.
fn string_literals(source: &str) -> Vec<(usize, String)> {
    let text: Vec<char> = source.chars().collect();
    let char_at = |at: usize| text.get(at).copied();
    let mut literals = Vec::new();
    let mut line = 1;
    let mut at = 0;
    while let Some(c) = char_at(at) {
        if c == '/' && char_at(at + 1) == Some('/') {
            while char_at(at).is_some_and(|c| c != '\n') {
                at += 1;
            }
        } else if c == '/' && char_at(at + 1) == Some('*') {
            // Block comments nest.
            let mut depth = 0;
            while let Some(c) = char_at(at) {
                if c == '/' && char_at(at + 1) == Some('*') {
                    depth += 1;
                    at += 2;
                } else if c == '*' && char_at(at + 1) == Some('/') {
                    depth -= 1;
                    at += 2;
                    if depth == 0 {
                        break;
                    }
                } else {
                    line += usize::from(c == '\n');
                    at += 1;
                }
            }
        } else if c == '\'' {
            // A char literal, escaped (`'\''`, `'\u{1f}'`) or not; else a lifetime or a label.
            let end = if char_at(at + 1) == Some('\\') {
                (at + 3..text.len()).find(|&end| text[end] == '\'')
            } else {
                (char_at(at + 2) == Some('\'')).then_some(at + 2)
            };
            at = end.map_or(at + 1, |end| end + 1);
        } else if c.is_alphanumeric() || c == '_' {
            let start = at;
            while char_at(at).is_some_and(|c| c.is_alphanumeric() || c == '_') {
                at += 1;
            }
            // `r"…"`, `r#"…"#`, `br"…"`, `cr"…"`: a raw string, ended by a quote and as many `#`.
            // `b"…"` and `c"…"` are read as plain strings from their quote.
            let word: String = text[start..at].iter().collect();
            let hashes = (at..).take_while(|&i| char_at(i) == Some('#')).count();
            if matches!(word.as_str(), "r" | "br" | "cr") && char_at(at + hashes) == Some('"') {
                let open = at + hashes + 1;
                let end = (open..text.len())
                    .find(|&i| text[i] == '"' && (1..=hashes).all(|k| char_at(i + k) == Some('#')))
                    .unwrap_or(text.len());
                let value: String = text[open..end].iter().collect();
                let spans = value.matches('\n').count();
                literals.push((line, value));
                line += spans;
                at = (end + 1 + hashes).min(text.len());
            }
        } else if c == '"' {
            let open = at + 1;
            let mut end = open;
            while let Some(c) = char_at(end) {
                match c {
                    '\\' => end += 2,
                    '"' => break,
                    _ => end += 1,
                }
            }
            let end = end.min(text.len());
            let written: String = text[open..end].iter().collect();
            let spans = written.matches('\n').count();
            literals.push((line, unescaped(&written)));
            line += spans;
            at = end + 1;
        } else {
            line += usize::from(c == '\n');
            at += 1;
        }
    }
    literals
}

/// A plain or byte string's text as the program receives it: `\x..`, `\u{…}`, the one-character
/// escapes and a line continuation (a backslash, the line end and the whitespace after it)
/// decoded. A raw string has no escapes and is never passed here.
fn unescaped(written: &str) -> String {
    let mut text = String::new();
    let mut chars = written.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\\' {
            text.push(c);
            continue;
        }
        match chars.next() {
            Some('n') => text.push('\n'),
            Some('t') => text.push('\t'),
            Some('r') => text.push('\r'),
            Some('0') => text.push('\0'),
            Some('x') => {
                let hex: String = chars.by_ref().take(2).collect();
                text.extend(u8::from_str_radix(&hex, 16).ok().map(char::from));
            }
            Some('u') => {
                let code: String = chars
                    .by_ref()
                    .skip_while(|&c| c == '{')
                    .take_while(|&c| c != '}')
                    .collect();
                text.extend(u32::from_str_radix(&code, 16).ok().and_then(char::from_u32));
            }
            Some('\n') => while chars.next_if(|c| c.is_whitespace()).is_some() {},
            // `\\`, `\"` and `\'` stand for the character itself.
            Some(other) => text.push(other),
            None => {}
        }
    }
    text
}

/// A literal's text names the program, as a word or the end of a path, in any case: the macOS
/// file system finds `Security` as well.
fn names_the_program(text: &str) -> bool {
    let path_end = format!("/{PROGRAM}");
    text.to_lowercase()
        .split(|c: char| !(c.is_alphanumeric() || matches!(c, '/' | '.' | '-' | '_')))
        .any(|word| word == PROGRAM || word.ends_with(&path_end))
}

/// A literal's text holds one of the program's keychain verbs (`find-…-password`, …).
fn holds_a_keychain_verb(text: &str) -> bool {
    let text = text.to_lowercase();
    ["generic", "internet"]
        .iter()
        .any(|kind| text.contains(&format!("-{kind}-password")))
}

/// 1-based lines on which a literal naming the program or holding a keychain verb starts.
fn flagged_lines(source: &str) -> Vec<usize> {
    let mut lines: Vec<usize> = string_literals(source)
        .into_iter()
        .filter(|(_, text)| names_the_program(text) || holds_a_keychain_verb(text))
        .map(|(line, _)| line)
        .collect();
    lines.dedup();
    lines
}

/// A fixture file's cases: blocks of Rust ended by a line holding only `---`, after a first
/// block that describes the file.
fn cases(file: &str) -> Vec<String> {
    file.replace("\r\n", "\n")
        .split("\n---\n")
        .skip(1)
        .map(|case| case.trim().to_owned())
        .filter(|case| !case.is_empty())
        .collect()
}

/// The known data lines, `path: exact trimmed text`, after `#` notes and blank lines.
fn data_lines(file: &str) -> Vec<(String, String)> {
    file.lines()
        .map(|line| line.trim_end_matches('\r'))
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .map(|line| {
            let (path, text) = line.split_once(": ").expect("`path: text`");
            (path.to_owned(), text.to_owned())
        })
        .collect()
}

fn rust_files(dir: &Path, found: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries {
        let path = entry.expect("a folder entry").path();
        if path.is_dir() {
            rust_files(&path, found);
        } else if path.extension().and_then(|e| e.to_str()) == Some("rs") {
            found.push(path);
        }
    }
}

#[test]
fn a_literal_naming_the_program_or_a_verb_is_found_wherever_it_stands_on_a_line() {
    let found = cases(include_str!("scan/found.txt"));
    assert_eq!(found.len(), 19, "the cases of `scan/found.txt`");
    let missed: Vec<&String> = found
        .iter()
        .filter(|case| flagged_lines(case).is_empty())
        .collect();
    assert!(missed.is_empty(), "not found: {missed:#?}");
}

#[test]
fn comments_and_longer_words_are_not_flagged() {
    let not_found = cases(include_str!("scan/not_found.txt"));
    assert_eq!(not_found.len(), 11, "the cases of `scan/not_found.txt`");
    let flagged: Vec<&String> = not_found
        .iter()
        .filter(|case| !flagged_lines(case).is_empty())
        .collect();
    assert!(flagged.is_empty(), "flagged: {flagged:#?}");
}

#[test]
fn a_flagged_line_is_where_its_literal_starts_after_comments_and_long_strings() {
    let source = format!(
        "/* one\n two */\nlet s = \"three\nfour\";\nlet c = run(\n    \"{PROGRAM}\",\n);\nlet d = r#\"{PROGRAM}\n\"#;"
    );
    assert_eq!(flagged_lines(&source), vec![6, 8]);
}

/// Outside the one place, no string literal in the source of the app crate or of a crate cut from it
/// names the program or holds a keychain verb, but for the known data lines; inside it, the name stands only in the command
/// that no test build compiles.
#[test]
fn only_the_one_place_spells_the_keychain_program_or_its_verbs() {
    let crate_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut files = vec![crate_dir.join("build.rs")];
    rust_files(&crate_dir.join("src"), &mut files);
    rust_files(&crate_dir.join("tests"), &mut files);
    for (_, area) in crate::area_crates::area_crates() {
        files.extend(Some(area.join("build.rs")).filter(|file| file.exists()));
        rust_files(&area.join("src"), &mut files);
        rust_files(&area.join("tests"), &mut files);
    }
    assert!(
        files.len() > 100,
        "the scan read {} files; it is not reading the crate",
        files.len()
    );

    let known = data_lines(include_str!("scan/data_lines.txt"));
    let mut seen = HashSet::new();
    let mut found = Vec::new();
    for path in &files {
        let relative = path
            .strip_prefix(crate_dir)
            .unwrap_or(path)
            .to_string_lossy()
            .replace('\\', "/");
        if relative == THE_ONE_PLACE {
            continue;
        }
        let source = std::fs::read_to_string(path)
            .expect("a source file")
            .replace("\r\n", "\n");
        let lines: Vec<&str> = source.lines().collect();
        for line in flagged_lines(&source) {
            let text = lines[line - 1].trim();
            match known.iter().position(|(p, t)| *p == relative && t == text) {
                Some(entry) => {
                    seen.insert(entry);
                }
                None => found.push(format!("{relative}:{line}: {text}")),
            }
        }
    }
    assert!(
        found.is_empty(),
        "build keychain commands with `keychain_command()` and the verbs of {THE_ONE_PLACE}; \
         these literals name the program or a keychain verb: {found:#?}"
    );
    let stale: Vec<_> = (0..known.len())
        .filter(|entry| !seen.contains(entry))
        .map(|entry| &known[entry])
        .collect();
    assert!(
        stale.is_empty(),
        "`scan/data_lines.txt` lists lines no longer found: {stale:?}"
    );

    let source = std::fs::read_to_string(crate_dir.join(THE_ONE_PLACE)).expect("the one place");
    let named: Vec<usize> = string_literals(&source)
        .into_iter()
        .filter(|(_, text)| names_the_program(text))
        .map(|(line, _)| line)
        .collect();
    let [line] = named.as_slice() else {
        panic!("{THE_ONE_PLACE} names the program once, in `keychain_command`: lines {named:?}");
    };
    let lines: Vec<&str> = source.lines().collect();
    let function = lines[..line - 1]
        .iter()
        .rposition(|text| text.contains("fn keychain_command"))
        .expect("the program is named inside `keychain_command`");
    assert!(
        lines[..function]
            .iter()
            .rev()
            .take_while(|text| {
                let text = text.trim_start();
                text.starts_with("#[") || text.starts_with("///")
            })
            .any(|text| text.trim() == NOT_IN_A_TEST_BUILD),
        "`keychain_command` naming the real program must carry {NOT_IN_A_TEST_BUILD}"
    );
}

/// Found by its bare name, a program a project's packages put first in the PATH would be handed the
/// login, and could answer that a deletion worked.
#[test]
fn the_program_is_named_by_its_whole_path() {
    let named: Vec<String> = string_literals(include_str!("../keychain.rs"))
        .into_iter()
        .map(|(_, text)| text)
        .filter(|text| names_the_program(text))
        .collect();
    assert_eq!(named, [format!("/usr/bin/{PROGRAM}")]);
}

/// The verbs the program takes, pinned once: the isolation tests read theirs from the same
/// constants, so a typo in one would otherwise pass. In pieces, like `PROGRAM`.
#[cfg(target_os = "macos")]
#[test]
fn each_verb_is_the_one_the_program_takes() {
    assert_eq!(super::FIND_ITEM, concat!("find-generic", "-password"));
    assert_eq!(super::DELETE_ITEM, concat!("delete-generic", "-password"));
}

/// A test build's command runs the installed stand-in from the test's own folder, which logs
/// each call, and without one a program that finds no item; never the program by name.
#[cfg(target_os = "macos")]
#[test]
fn a_test_builds_keychain_command_runs_a_stand_in() {
    use super::test_support::KeychainStandIn;

    assert_eq!(super::keychain_command().get_program(), "/bin/sh");

    let stand_in = KeychainStandIn::install(&[]);
    let program = super::keychain_command().get_program().to_owned();
    assert!(
        Path::new(&program).starts_with(std::env::temp_dir()),
        "the stand-in runs from the test's folder: {program:?}"
    );
    drop(stand_in);
    assert_eq!(super::keychain_command().get_program(), "/bin/sh");

    let again = KeychainStandIn::install(&[(&["probe", "-s", "item"], "answer")]);
    let output = super::keychain_command()
        .args(["probe", "-s", "item"])
        .output()
        .expect("the stand-in runs");
    assert_eq!(String::from_utf8_lossy(&output.stdout), "answer");
    assert_eq!(again.calls(), [["probe", "-s", "item"]]);
}

/// A second stand-in over a live one would be cleared by the first one's drop and leave its
/// test asserting nothing, so it is refused.
#[cfg(target_os = "macos")]
#[test]
#[should_panic(expected = "already installed on this thread")]
fn a_second_stand_in_over_a_live_one_is_refused() {
    use super::test_support::KeychainStandIn;

    let _first = KeychainStandIn::install(&[]);
    let _second = KeychainStandIn::install(&[]);
}

/// The item is asked for and deleted by name, so a name that is off by one letter would leave the copy
/// where it is, or reach an item of the person's.
#[test]
fn the_item_of_a_folder_is_the_one_claude_code_makes() {
    assert_eq!(
        super::sign_in_items(Path::new("/Users/stark/.claude")),
        ["Claude Code-credentials-ce4c8c26"]
    );
    assert_eq!(
        super::sign_in_items(Path::new(
            "/Users/stark/Library/Application Support/dev.jinan.ontology-atlas/agent-config/claude-acp"
        )),
        ["Claude Code-credentials-85f2eaa5"]
    );
}

/// macOS may hand out a Korean home folder's name decomposed. Claude Code names the item after the
/// composed form, and the copy of an earlier Atlas stands under the other.
#[test]
fn a_decomposed_name_looks_for_the_composed_item_first() {
    let composed = "/Users/\u{D55C}/agent-config/claude-acp";
    let decomposed = "/Users/\u{1112}\u{1161}\u{11AB}/agent-config/claude-acp";
    let items = super::sign_in_items(Path::new(decomposed));
    assert_eq!(items.len(), 2);
    assert_eq!(items[..1], super::sign_in_items(Path::new(composed))[..]);
}
