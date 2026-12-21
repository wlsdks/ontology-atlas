use std::path::{Path, PathBuf};

/// Where the one command for the real program is built, relative to the crate.
const THE_ONE_PLACE: &str = "src/acp/isolation/keychain.rs";

/// The attribute that leaves that command out of every test build.
const NOT_IN_A_TEST_BUILD: &str = r#"#[cfg(all(target_os = "macos", not(test)))]"#;

/// The program argument of the `Command::new(` call that starts at `from`, up to its matching
/// parenthesis or the end of the line.
fn program_argument(line: &str, from: usize) -> &str {
    let open = from + "Command::new(".len();
    let mut depth = 1;
    for (offset, ch) in line[open..].char_indices() {
        match ch {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    return line[open..open + offset].trim();
                }
            }
            _ => {}
        }
    }
    line[open..].trim()
}

/// The program argument names `security` itself, bare or by a path.
fn names_the_real_program(argument: &str) -> bool {
    argument == "\"security\"" || argument.ends_with("/security\"")
}

/// 1-based lines of `source` that build a command for the real program.
fn real_program_lines(source: &str) -> Vec<usize> {
    source
        .lines()
        .enumerate()
        .filter(|(_, line)| {
            line.match_indices("Command::new(")
                .any(|(from, _)| names_the_real_program(program_argument(line, from)))
        })
        .map(|(at, _)| at + 1)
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
fn a_command_for_the_real_program_is_found_however_it_is_spelled() {
    // Spelled through `new` so that this file's own source names no call for the scan to find.
    let new = "Command::new";
    let fixture = [
        format!(r#"let a = std::process::{new}("security");"#),
        format!(r#"let b = {new}("/usr/bin/security").args(["find-generic-password"]);"#),
        r#"let c = keychain_command();"#.to_owned(),
        format!(r#"let d = {new}("git").args(["security"]);"#),
        format!(r#"let e = {new}(program_for("security"));"#),
        r#"    "security","#.to_owned(),
    ]
    .join("\n");
    assert_eq!(real_program_lines(&fixture), vec![1, 2]);
}

/// The crate's code and tests build a command for the real program in one place, which no test
/// build compiles: a test that reaches the keychain gets the stand-in, never this computer's.
#[test]
fn no_test_build_can_run_the_real_keychain_program() {
    let crate_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut files = Vec::new();
    rust_files(&crate_dir.join("src"), &mut files);
    rust_files(&crate_dir.join("tests"), &mut files);
    assert!(
        files.len() > 100,
        "the scan read {} files; it is not reading the crate",
        files.len()
    );

    let mut found = Vec::new();
    for path in &files {
        let source = std::fs::read_to_string(path).expect("a source file");
        let relative = path
            .strip_prefix(crate_dir)
            .unwrap_or(path)
            .to_string_lossy()
            .replace('\\', "/");
        for line in real_program_lines(&source) {
            found.push((relative.clone(), line));
        }
    }
    let [(place, line)] = found.as_slice() else {
        panic!(
            "build keychain commands with `keychain_command()`, which runs a stand-in in a test \
             build; these name the real program: {found:?}"
        );
    };
    assert_eq!(place, THE_ONE_PLACE);

    let source = std::fs::read_to_string(crate_dir.join(THE_ONE_PLACE)).expect("the one place");
    let lines: Vec<&str> = source.lines().collect();
    let function = lines[..line - 1]
        .iter()
        .rposition(|text| text.contains("fn keychain_command"))
        .expect("the command is built inside `keychain_command`");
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

/// A test build's command runs the installed stand-in from the test's own folder, and without
/// one a program that finds no item; never `security` by name.
#[cfg(target_os = "macos")]
#[test]
fn a_test_builds_keychain_command_runs_a_stand_in() {
    assert_eq!(super::keychain_command().get_program(), "/usr/bin/false");

    let stand_in = super::test_support::KeychainStandIn::install(&[]);
    let program = super::keychain_command().get_program().to_owned();
    assert!(
        Path::new(&program).starts_with(std::env::temp_dir()),
        "the stand-in runs from the test's folder: {program:?}"
    );
    drop(stand_in);
    assert_eq!(super::keychain_command().get_program(), "/usr/bin/false");
}
