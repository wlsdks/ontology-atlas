use std::path::Path;

use super::{FILES_MAX, files_opened};
use crate::work_status::tracked_files::Act;

/// The files named in `/w`, in `/` spelling on every system, a changed one with a `*` behind it.
fn named(command: &str) -> Vec<String> {
    files_opened(command, Some(Path::new("/w")))
        .iter()
        .map(|file| {
            let mark = if file.act == Act::Change { "*" } else { "" };
            let path = file.path.to_string_lossy().replace('\\', "/");
            format!("{path}{mark}")
        })
        .collect()
}

#[test]
fn a_literal_path_given_to_a_program_that_opens_it_is_named() {
    for (command, expected) in [
        ("cat a.ts", vec!["/w/a.ts"]),
        ("cat /x/a.ts b.ts", vec!["/x/a.ts", "/w/b.ts"]),
        ("cat -n -- '-odd name.ts'", vec!["/w/-odd name.ts"]),
        ("/bin/cat \"a b.ts\"", vec!["/w/a b.ts"]),
        ("head -20 a.ts", vec!["/w/a.ts"]),
        ("head -n 20 a.ts", vec!["/w/a.ts"]),
        ("tail -n +5 a.ts", vec!["/w/a.ts"]),
        ("tail --lines=5 a.ts", vec!["/w/a.ts"]),
        ("nl -ba a.ts", vec!["/w/a.ts"]),
        ("wc -l a.ts b.ts", vec!["/w/a.ts", "/w/b.ts"]),
        ("sed -n '1,$p' a.ts", vec!["/w/a.ts"]),
        ("sed -n -e 5p -e 7p a.ts", vec!["/w/a.ts"]),
        ("sed -i '' 's/a/b/' a.ts", vec!["/w/a.ts*"]),
        ("sed -i.bak 's/a/b/' a.ts", vec!["/w/a.ts*"]),
        ("sed -Ei 's/a/b/' a.ts b.ts", vec!["/w/a.ts*", "/w/b.ts*"]),
        ("grep -n \"foo$\" a.ts", vec!["/w/a.ts"]),
        ("grep -rn -A 3 x a.ts", vec!["/w/a.ts"]),
        ("grep -e x -e y a.ts", vec!["/w/a.ts"]),
        ("rg -n --max-count 3 x a.ts", vec!["/w/a.ts"]),
        ("cat a.ts | grep x | head -5", vec!["/w/a.ts"]),
        ("git diff | grep x", vec![]),
        ("cat a.ts 2>&1 | head", vec!["/w/a.ts"]),
        ("cat a.ts; cat b.ts 2>/dev/null", vec!["/w/a.ts"]),
        ("cat a.ts; cat b.ts || true", vec!["/w/a.ts"]),
        ("FOO=1 cat a.ts", vec!["/w/a.ts"]),
        ("cat a.ts; sed -i '' s/a/b/ a.ts", vec!["/w/a.ts*"]),
        ("cargo test && cat a.ts", vec!["/w/a.ts"]),
        ("cat a.ts &&\n  cat b.ts", vec!["/w/a.ts", "/w/b.ts"]),
    ] {
        assert_eq!(named(command), expected, "{command}");
    }
}

#[test]
fn a_leading_cd_to_a_literal_path_moves_the_folder() {
    assert_eq!(named("cd /x && cat a.ts"), ["/x/a.ts"]);
    assert_eq!(
        named("cd sub && cat a.ts; cat b.ts"),
        ["/w/sub/a.ts", "/w/sub/b.ts"]
    );
    assert_eq!(named("cd 'a b'\ncat a.ts"), ["/w/a b/a.ts"]);
    for command in [
        "cd $D && cat a.ts",
        "cd ~/x && cat a.ts",
        "cd && cat a.ts",
        "cd - && cat a.ts",
        "test -d x && cd x; cat a.ts",
        "builtin cd x; cat a.ts",
        "pushd x; cat a.ts",
        "eval \"$X\"; cat a.ts",
        "$X; cat a.ts",
        "(cd x && cat a.ts)",
    ] {
        assert!(named(command).is_empty(), "{command}");
    }
}

/// `/x` is no absolute path on Windows, where no step is read.
#[cfg(unix)]
#[test]
fn a_folder_that_is_not_known_names_only_absolute_paths() {
    assert!(files_opened("cat a.ts", None).is_empty());
    assert_eq!(files_opened("cat /x/a.ts", None).len(), 1);
}

#[test]
fn an_uncertain_form_names_nothing_at_all() {
    for command in [
        "cat $F",
        "cat \"$F\"",
        "cat a.ts $F",
        "cat a.ts; cat ${F}",
        "cat $(git ls-files)",
        "cat `echo a.ts`",
        "grep x src/",
        "grep -rn x .",
        "grep x src/ && cat a.ts",
        "rg x",
        "cat src/*.ts",
        "cat a.{ts,js}",
        "cat ~/a.ts",
        "for f in a.ts b.ts; do cat $f; done",
        "for f in 1 2; do cat a.ts; done",
        "while read l; do cat a.ts; done",
        "if true; then cat a.ts; fi",
        "{ cat a.ts; }",
        "cat > a.ts <<'E'\nx\nE",
        "cat a.ts - <<E\nx\nE\ncat b.ts",
        "sleep 1 & cat a.ts",
        "rg --files a.ts",
        "rg -g x y a.ts",
        "grep --include=b x a.ts",
        "grep -f patterns a.ts",
        "sed -f script a.ts",
        "exit 0; cat a.ts",
        "cat API_TOKEN=marker/a.ts",
    ] {
        assert!(named(command).is_empty(), "{command}");
    }
}

#[test]
fn a_command_that_may_not_have_run_names_nothing() {
    assert_eq!(
        named("cargo test && cat a.ts; echo done"),
        Vec::<String>::new()
    );
    assert_eq!(
        named("cargo test && cat a.ts || true"),
        Vec::<String>::new()
    );
    assert_eq!(named("grep x a.ts && cat b.ts"), ["/w/a.ts"]);
    assert!(
        named("grep -q x a.ts b.ts").is_empty(),
        "it stops at the first match"
    );
    assert!(
        named("sed 5q a.ts b.ts").is_empty(),
        "it stops inside the first file"
    );
    assert_eq!(named("sed 5q a.ts"), ["/w/a.ts"]);
}

/// Review: a failure nobody sees may be a file that never opened.
#[test]
fn a_hidden_failure_names_nothing() {
    for command in [
        "cat a.ts || true",
        "cat a.ts || cat b.ts",
        "cat a.ts && ls || echo none",
        "cat a.ts 2>/dev/null",
        "cat a.ts 2>>log | head",
        "cat a.ts &>/dev/null; echo done",
    ] {
        assert!(named(command).is_empty(), "{command}");
    }
}

#[test]
fn a_program_that_is_not_listed_names_nothing() {
    for command in [
        "less a.ts",
        "cp a.ts b.ts",
        "./cat a.ts",
        "git show a.ts",
        "timeout 5 cat a.ts",
        "bash -c 'cat a.ts'",
        "echo x > a.ts",
    ] {
        assert!(named(command).is_empty(), "{command}");
    }
}

#[test]
fn a_step_names_at_most_twenty_files() {
    let many: Vec<String> = (0..30).map(|index| format!("f{index}")).collect();
    assert_eq!(named(&format!("cat {}", many.join(" "))).len(), FILES_MAX);
}
