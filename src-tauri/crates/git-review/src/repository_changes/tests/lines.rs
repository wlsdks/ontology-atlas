//! The lines of a file against what `git diff` prints of it.

use super::*;

/// Each line as `git diff` signs it, with its number before and after.
fn drawn(file: &Value) -> Vec<(char, Value, Value, String)> {
    let lines = file["content"]["lines"].as_array();
    let lines = lines.unwrap_or_else(|| panic!("lines in {file}"));
    let line = |line: &Value| {
        let sign = match line["kind"].as_str().unwrap() {
            "same" => ' ',
            "removed" => '-',
            "added" => '+',
            _ => '~',
        };
        let pieces = line["pieces"].as_array().unwrap();
        let text = pieces.iter().map(|piece| piece["text"].as_str().unwrap());
        (
            sign,
            line["old"].clone(),
            line["new"].clone(),
            text.collect(),
        )
    };
    lines.iter().map(line).collect()
}

fn signed(file: &Value) -> Vec<String> {
    drawn(file)
        .into_iter()
        .map(|(sign, _, _, text)| format!("{sign}{text}"))
        .collect()
}

/// The same from the patch Git prints, a gap between two places.
fn of_git(patch: &str) -> Vec<(char, Value, Value, String)> {
    let mut lines = Vec::new();
    let (mut old, mut new) = (0, 0);
    let mut is_in_a_place = false;
    for line in patch.lines() {
        if let Some(ranges) = line.strip_prefix("@@ -") {
            let mut starts = ranges.split(['+', ' ']).filter(|part| !part.is_empty());
            let mut first = || starts.next().unwrap().split(',').next().unwrap().parse();
            (old, new) = (first().unwrap(), first().unwrap());
            if is_in_a_place {
                lines.push(('~', Value::Null, Value::Null, String::new()));
            }
            is_in_a_place = true;
            continue;
        }
        if !is_in_a_place || line.starts_with('\\') {
            continue;
        }
        let (sign, text) = (line.chars().next().unwrap(), line[1..].to_string());
        lines.push(match sign {
            '-' => (sign, json!(old), Value::Null, text),
            '+' => (sign, Value::Null, json!(new), text),
            _ => (sign, json!(old), json!(new), text),
        });
        old += u64::from(sign != '+');
        new += u64::from(sign != '-');
    }
    lines
}

const DOCUMENT: &str = "---\nkind: domain\ntitle: Orders\n---\n\n# Orders\n\n- The basket.\n- The receipt.\n\nOne.\n\nTwo.\n\nThree.\n\nFour.\n\nFive.\n\nSix.\nEnd\n";

#[test]
fn the_lines_their_numbers_and_their_order_are_those_of_git_diff() {
    let code = numbered(60);
    let files = [
        ("a.md", DOCUMENT),
        ("src/a.ts", &code),
        ("gone.ts", "1\n2\n"),
    ];
    let planted = Planted::new("lines-as-git", &files);
    let document = DOCUMENT
        .replace(
            "kind: domain\ntitle: Orders",
            "kind: capability\ntitle: Order",
        )
        .replace("- The basket.", "* The basket and what is in it.")
        .replace("One.\n", "")
        .replace("Six.\nEnd\n", "Six.\nMore.\nEnd");
    planted.write("a.md", document);
    let code = code
        .replace("line 2\n", "")
        .replace("line 30\n", "line thirty\nline and a half\n")
        .replace("line 60\n", "last line\n");
    planted.write("src/a.ts", code);
    planted.remove("gone.ts");
    let files = ["a.md", "src/a.ts", "gone.ts"];
    let answer = planted.lines(None, &files, &[]);
    for (at, path) in files.into_iter().enumerate() {
        let git = of_git(&planted.git(&["diff", "HEAD", "--", path]));
        assert!(!git.is_empty());
        assert_eq!(drawn(&answer[at]), git, "{path}");
        let changed = git
            .iter()
            .filter(|line| ['-', '+'].contains(&line.0))
            .count();
        assert_eq!(
            of(&answer[at], &["changed", "shown"]),
            json!([changed, changed])
        );
        assert_eq!(answer[at]["stamp"], planted.row(path)["stamp"], "{path}");
    }
}

#[test]
fn a_renamed_file_and_a_new_one_are_read_under_their_own_names() {
    let planted = Planted::new("lines-renamed", &[("old.txt", &numbered(20))]);
    planted.git(&["mv", "old.txt", "new.txt"]);
    planted.write("new.txt", numbered(20).replace("line 9\n", "line nine\n"));
    planted.write("-n.txt", "one\r\ntwo");
    planted.write("empty.txt", "");
    let answer = planted.lines(None, &["new.txt", "-n.txt", "empty.txt"], &[]);
    let changed: Vec<_> = signed(&answer[0])
        .into_iter()
        .filter(|line| !line.starts_with(' '))
        .collect();
    assert_eq!(changed, ["-line 9", "+line nine"]);
    assert_eq!(signed(&answer[1]), ["+one", "+two"]);
    assert_eq!(answer[1]["changed"], 2);
    assert_eq!(
        answer[2]["content"],
        json!({ "form": "lines", "lines": [] })
    );
}

/// Two long lines a block apart cannot be compared by eye.
#[test]
fn a_long_line_stands_over_its_own_new_one_and_a_short_block_keeps_gits_order() {
    let long = "word ".repeat(30);
    let two = |first: &str, second: &str| format!("top\n{first}\n{second}\nend\n");
    let before = two(&format!("{long}a"), "short a");
    let files = [
        ("long.md", before.as_str()),
        ("short.md", "top\na\nb\nend\n"),
    ];
    let planted = Planted::new("lines-long", &files);
    let changed = |path: &str, text: &str| {
        planted.write(path, text);
        let lines = signed(&planted.lines(None, &[path], &[])[0]);
        let signs = lines.iter().map(|line| line.chars().next().unwrap());
        signs.collect::<String>()
    };
    let after = two(&format!("{long}b"), "short b");
    assert_eq!(changed("long.md", &after), " -+-+ ");
    let one_more = two(&format!("{long}b"), "short b\nshort c");
    assert_eq!(changed("long.md", &one_more), " --+++ ", "not one for one");
    assert_eq!(changed("short.md", "top\nc\nd\nend\n"), " --++ ");
    // 120 characters are not over 120, and a Hangul syllable is one.
    let hangul = |last: &str| two(&"\u{ac00}".repeat(119), "x").replace("\nx", last);
    planted.write("short.md", hangul("a\nb"));
    planted.commit_all("hangul");
    assert_eq!(changed("short.md", &hangul("c\nd")), " --++ ");
}

#[test]
fn the_changed_words_of_two_lines_are_marked() {
    let planted = Planted::new("lines-marks", &[("a.md", "The order is paid now.\nold\n")]);
    planted.write("a.md", "The order is sent now.\nnew text\n");
    let answer = planted.lines(None, &["a.md"], &[]);
    let lines = answer[0]["content"]["lines"].as_array().unwrap();
    let piece = |text: &str, marked: bool| json!({ "text": text, "marked": marked });
    let words = |word: &str| {
        json!([
            piece("The order is ", false),
            piece(word, true),
            piece(" now.", false)
        ])
    };
    assert_eq!(lines[0]["pieces"], words("paid"));
    assert_eq!(lines[2]["pieces"], words("sent"));
    // Nothing of the line was kept, which its band says already.
    assert_eq!(lines[1]["pieces"], json!([piece("old", false)]));
    assert_eq!(lines[3]["pieces"], json!([piece("new text", false)]));
}

/// Words that came on both sides of a bracket are one change to a reader.
#[test]
fn marks_parted_by_a_sign_or_two_are_one_on_both_lines() {
    let planted = Planted::new("lines-joined", &[("a.md", "\n")]);
    let marked = |before: &str, after: &str| {
        planted.write("a.md", format!("{before}\n"));
        planted.commit_all("before");
        planted.write("a.md", format!("{after}\n"));
        let answer = planted.lines(None, &["a.md"], &[]);
        let line = |at: usize| {
            let pieces = answer[0]["content"]["lines"][at]["pieces"].as_array();
            let drawn = pieces.unwrap().iter().map(|piece| {
                let text = piece["text"].as_str().unwrap();
                if piece["marked"] == true {
                    format!("<{text}>")
                } else {
                    text.to_string()
                }
            });
            drawn.collect::<String>()
        };
        (line(0), line(1))
    };
    let of = |before: &str, after: &str| (before.to_string(), after.to_string());
    let (few, more) = (
        "call () then stop all of it",
        "call one(two) then stop all of it",
    );
    let joined = "call <one(two>) then stop all of it";
    assert_eq!(marked(few, more), of(few, joined), "words that came");
    assert_eq!(marked(more, few), of(joined, few), "words that went");
    let (few, more) = (
        "call (), () then stop all",
        "call (one), (two) then stop all",
    );
    let apart = "call (<one>), (<two>) then stop all";
    assert_eq!(marked(few, more), of(few, apart), "four signs between them");
}

/// A minified file has lines of megabytes, and comparing two of those by word would take minutes.
#[test]
fn a_very_long_line_is_sent_whole_without_marks_and_in_time() {
    let line = |end: &str| format!("{}{end}\n", "a = b; ".repeat(60_000));
    let many: String = (0..400)
        .map(|at| format!("{at} {}", "word ".repeat(600)))
        .collect();
    let planted = Planted::new("lines-minified", &[("a.js", &line("1")), ("b.txt", &many)]);
    planted.write("a.js", line("2"));
    planted.write("b.txt", many.replace("word 1", "word 2"));
    let started = Instant::now();
    let answer = planted.lines(None, &["a.js", "b.txt"], &[]);
    assert!(started.elapsed().as_secs() < 20, "{:?}", started.elapsed());
    let lines = answer[0]["content"]["lines"].as_array().unwrap();
    assert_eq!(lines.len(), 2);
    assert_eq!(lines[0]["pieces"].as_array().unwrap().len(), 1);
}

#[test]
fn over_a_thousand_changed_lines_start_folded_and_three_thousand_are_shown() {
    let planted = Planted::new("lines-folded", &[("a.md", "1\n"), ("b.ts", "1\n")]);
    let counts = |path: &str, lines: usize, open: &[&str]| {
        planted.write(path, format!("1\n{}", numbered(lines)));
        let answer = planted.lines(None, &[path], open);
        let content = &answer[0]["content"];
        let sent = content["lines"].as_array().map(|lines| {
            let is_changed = |line: &&Value| line["kind"] != "same";
            lines.iter().filter(is_changed).count()
        });
        (
            of(&answer[0], &["changed", "shown"]),
            content["why"].clone(),
            sent,
        )
    };
    for path in ["a.md", "b.ts"] {
        let shown =
            |changed: usize, shown: usize| (json!([changed, shown]), Value::Null, Some(shown));
        let folded = |changed: usize| (json!([changed, 0]), json!("folded"), None);
        assert_eq!(counts(path, 1_000, &[]), shown(1_000, 1_000));
        assert_eq!(counts(path, 1_001, &[]), folded(1_001));
        assert_eq!(planted.row(path)["folded"], true);
        assert_eq!(planted.row(path)["startsTicked"], true);
        assert_eq!(counts(path, 1_001, &[path]), shown(1_001, 1_001));
        assert_eq!(counts(path, 3_001, &[]), folded(3_001));
        assert_eq!(counts(path, 3_001, &[path]), shown(3_001, 3_000));
    }
}

#[test]
fn a_file_without_lines_says_why_and_the_others_keep_theirs() {
    let files = [
        ("a.bin", "\0a"),
        ("a.png", "\0a"),
        ("a.txt", "1\n"),
        ("b.txt", "1\n"),
    ];
    let planted = Planted::new("lines-none", &files);
    planted.write("a.bin", "\0b");
    planted.write("a.png", "\0b");
    planted.write("new.png", "\0b");
    planted.write("a.txt", "2\n");
    planted.write("huge.txt", numbered(300_000));
    planted.write(".env", "A=1\n");
    planted.nested("other");
    let expected = [
        ("a.bin", "binary"),
        ("a.png", "image"),
        ("new.png", "image"),
        ("huge.txt", "tooLarge"),
        (".env", "secret"),
        ("other", "noTick"),
        ("b.txt", "unreadable"),
        ("nowhere", "unreadable"),
    ];
    let asked: Vec<&str> = expected
        .iter()
        .map(|(path, _)| *path)
        .chain(["a.txt"])
        .collect();
    let answer = planted.lines(None, &asked, &[]);
    for (at, (path, why)) in expected.into_iter().enumerate() {
        assert_eq!(answer[at]["path"], path);
        let none = json!({ "form": "none", "why": why });
        assert_eq!(answer[at]["content"], none, "{path}");
    }
    assert_eq!(signed(&answer[expected.len()]), ["-1", "+2"]);
}

/// No attribute names the file here, as in a commit from before LFS was set up or after it left.
#[test]
fn a_pointer_is_known_by_its_form_and_its_text_is_never_sent() {
    let (one, two) = ("a1".repeat(32), "b2".repeat(32));
    let pointer = |host: &str, more: &str, hash: &str| {
        format!("version https://{host}/spec/v1\n{more}oid sha256:{hash}\nsize 12345\n")
    };
    let of_now = pointer("git-lfs.github.com", "", &one);
    let older = pointer("hawser.github.com", "", &one);
    let extended = pointer("git-lfs.github.com", "ext-0-foo sha256:ab\n", &one);
    let short = pointer("git-lfs.github.com", "", "a1b2");
    let text = "version https://example.com/spec/v1\nand what it says\n".to_string();
    let files = [
        ("now.bin", &of_now, true),
        ("older.bin", &older, true),
        ("extended.bin", &extended, true),
        ("short.txt", &short, false),
        ("text.txt", &text, false),
        ("word.txt", &"version 2 of the plan\n".to_string(), false),
    ];
    let planted = Planted::new("lines-pointer", &[("a.txt", "1\n")]);
    let paths = files.map(|(path, _, _)| path);
    let check = |answer: &Value, at: &str| {
        for (index, (path, _, is_pointer)) in files.into_iter().enumerate() {
            let why = &answer[index]["content"]["why"];
            assert_eq!(why == "lfs", is_pointer, "{path} {at}: {why}");
            assert_eq!(why.is_null(), !is_pointer, "{path} {at}: {why}");
        }
        for hash in [&one, &two] {
            assert!(!answer.to_string().contains(hash.as_str()), "{at}");
        }
    };
    for (path, before, _) in files {
        planted.write(path, before);
    }
    check(&planted.lines(None, &paths, &paths), "new");
    let added = planted.commit_all("added");
    check(&planted.lines(Some(&added), &paths, &paths), "added");
    for (path, before, _) in files {
        planted.write(
            path,
            before.replace(&one, &two).replace("12345", "67") + "more\n",
        );
    }
    check(&planted.lines(None, &paths, &paths), "changed");
    planted.write("now.bin", "the file itself\n");
    let answer = planted.lines(None, &["now.bin"], &[]);
    assert_eq!(answer[0]["content"]["why"], "lfs", "one side is a pointer");
}

#[test]
fn a_conflict_shows_the_file_with_its_marks() {
    let planted = Planted::unborn("lines-conflict");
    planted.two_sides("a.txt");
    planted.tries(&["merge", "side"]);
    let answer = planted.lines(None, &["a.txt"], &[]);
    let expected = [
        " one",
        "+<<<<<<< HEAD",
        " ours",
        "+=======",
        "+theirs",
        "+>>>>>>> side",
        " three",
    ];
    assert_eq!(signed(&answer[0]), expected);
}

#[test]
fn a_file_before_the_first_commit_is_all_added() {
    let planted = Planted::unborn("lines-unborn");
    planted.write("a.txt", "1\n");
    planted.write("staged.txt", "1\n");
    planted.git(&["add", "staged.txt"]);
    let answer = planted.lines(None, &["a.txt", "staged.txt"], &[]);
    assert_eq!(signed(&answer[0]), ["+1"]);
    assert_eq!(signed(&answer[1]), ["+1"]);
}

/// To Git the name of a file stands for a folder of that name as well.
#[test]
fn a_file_that_became_a_folder_shows_its_own_lines_alone() {
    let planted = Planted::new("lines-folder", &[("a", "1\n"), ("b/inner.txt", "2\n")]);
    planted.remove("a");
    planted.write("a/inner.txt", "3\n");
    fs::remove_dir_all(planted.work.join("b")).unwrap();
    planted.write("b", "4\n");
    planted.git(&["add", "--all"]);
    let asked = ["a", "a/inner.txt", "b", "b/inner.txt"];
    let expected = [["-1"], ["+3"], ["+4"], ["-2"]];
    let answer = planted.lines(None, &asked, &[]);
    // Git takes the name for the folder, so the row says why it has no tick.
    assert_eq!(answer[0]["content"]["why"], "noTick");
    assert_eq!([1, 2, 3].map(|at| signed(&answer[at])), expected[1..]);
    let stamp = || planted.row("a")["stamp"].clone();
    assert_eq!(stamp(), stamp());
    let commit = planted.commit_all("the other way round");
    let answer = planted.lines(Some(&commit), &asked, &[]);
    assert_eq!([0, 1, 2, 3].map(|at| signed(&answer[at])), expected);
}

#[test]
fn a_past_commit_is_read_against_its_first_parent() {
    let planted = Planted::unborn("lines-commit");
    planted.write("a.txt", "1\n");
    let root = planted.commit_all("root");
    planted.write("keep.txt", numbered(20));
    planted.commit_all("another");
    planted.git(&["mv", "keep.txt", "moved.txt"]);
    planted.write(
        "moved.txt",
        numbered(20).replace("line 20\n", "line twenty\n"),
    );
    let renamed = planted.commit_all("renamed");
    planted.git(&["switch", "-qc", "side", "HEAD~1"]);
    planted.write("b.txt", "side\n");
    planted.commit_all("side");
    planted.git(&["switch", "-q", "main"]);
    planted.git(&["merge", "-q", "--no-ff", "-m", "merge", "side"]);
    let merge = planted.git(&["rev-parse", "HEAD"]);
    planted.write("a.txt", "not committed\n");

    let of_root = planted.lines(Some(&root), &["a.txt", "moved.txt"], &[]);
    assert_eq!(signed(&of_root[0]), ["+1"]);
    assert_eq!(of(&of_root[0], &["stamp", "changed"]), json!([null, 1]));
    assert_eq!(
        of_root[1]["content"]["why"], "unreadable",
        "it has no such file"
    );
    let of_rename = planted.lines(Some(&renamed), &["moved.txt"], &[]);
    let last = signed(&of_rename[0]);
    assert_eq!(last[last.len() - 2..], ["-line 20", "+line twenty"]);
    assert_eq!(of_rename[0]["changed"], 2);
    let of_merge = planted.lines(Some(&merge), &["b.txt"], &[]);
    assert_eq!(signed(&of_merge[0]), ["+side"]);
}

#[test]
fn a_stash_has_the_lines_of_its_untracked_files_too() {
    let planted = Planted::unborn("lines-stash");
    planted.write("a.txt", "1\n");
    planted.commit_all("root");
    planted.write("a.txt", "2\n");
    planted.write("new.txt", "new\n");
    planted.write(".env", "TOKEN=1\n");
    planted.git(&["stash", "push", "-q", "-u"]);
    let stash = planted.git(&["rev-parse", "stash@{0}"]);
    let answer = planted.lines(Some(&stash), &["a.txt", "new.txt", ".env"], &[]);
    assert_eq!(signed(&answer[0]), ["-1", "+2"]);
    assert_eq!(signed(&answer[1]), ["+new"]);
    assert_eq!(answer[2]["content"]["why"], "secret");
}

#[test]
fn a_stash_that_took_a_secret_name_away_withholds_its_untracked_files() {
    let planted = Planted::unborn("lines-stash-secret");
    let login = "{\n  \"user\": \"mina\",\n  \"password\": \"planted\"\n}\n";
    planted.write("a.txt", "1\n");
    planted.write("credentials.json", login);
    planted.commit_all("root");
    let stashed = || {
        planted.git(&["stash", "push", "-q", "-u"]);
        let stash = planted.git(&["rev-parse", "stash@{0}"]);
        let answer = planted.lines(Some(&stash), &["a.txt", "new.txt", "notes.txt"], &[]);
        [0, 1, 2].map(|at| answer[at]["content"]["why"].clone())
    };
    let change = || {
        planted.write("a.txt", "2\n");
        planted.write("new.txt", "new\n");
        planted.write("notes.txt", login);
    };

    change();
    std::fs::remove_file(planted.work.join("credentials.json")).unwrap();
    let secret = json!("secret");
    assert_eq!(stashed(), [Value::Null, secret.clone(), secret.clone()]);
    change();
    planted.write("credentials.json", "{}\n");
    assert_eq!(stashed(), [Value::Null, Value::Null, secret]);
}

#[test]
fn a_stash_withholds_a_text_that_was_only_staged_under_a_secret_name() {
    let planted = Planted::unborn("lines-stash-staged");
    let login = "{\n  \"user\": \"mina\",\n  \"password\": \"planted\"\n}\n";
    let whys = |options: &[&str], paths: &[&str]| {
        planted.git(&[&["stash", "push", "-q"], options].concat());
        let stash = planted.git(&["rev-parse", "stash@{0}"]);
        let answer = planted.lines(Some(&stash), paths, &[]);
        let whys = answer.as_array().unwrap().iter();
        whys.map(|file| file["content"]["why"].clone())
            .collect::<Vec<_>>()
    };
    planted.write("a.txt", "1\n");
    planted.write("b.txt", "1\n");
    planted.commit_all("root");
    let staged = || {
        planted.write("credentials.json", login);
        planted.git(&["add", "credentials.json"]);
        planted.write("a.txt", "2\n");
    };
    let secret = json!("secret");

    staged();
    std::fs::remove_file(planted.work.join("credentials.json")).unwrap();
    planted.write("b.txt", login);
    let without = whys(&[], &["a.txt", "b.txt"]);
    assert_eq!(without, [Value::Null, secret.clone()], "a tracked file");

    staged();
    std::fs::remove_file(planted.work.join("credentials.json")).unwrap();
    planted.write("notes.txt", format!("{login}more\n").as_str());
    let gone = whys(&["-u"], &["a.txt", "notes.txt"]);
    assert_eq!(gone, [Value::Null, secret.clone()], "an untracked file");

    staged();
    planted.write("credentials.json", "{}\n");
    planted.write("new.txt", "new\n");
    planted.write("notes.txt", login);
    let stands = whys(&["-u"], &["a.txt", "new.txt", "notes.txt"]);
    assert_eq!(
        stands,
        [Value::Null, Value::Null, secret],
        "another text stands there"
    );
}

/// Everything the commit holds would read as added by it.
#[test]
fn a_commit_whose_parent_is_not_here_has_no_lines() {
    let planted = Planted::new("lines-shallow", &[("a.txt", "1\n")]);
    planted.write("a.txt", "2\n");
    let commit = planted.commit_all("second");
    planted.write(".git/shallow", format!("{commit}\n"));
    let answer = planted.lines(Some(&commit), &["a.txt"], &[]);
    assert_eq!(answer[0]["content"]["why"], "unreadable");
}

#[test]
fn an_id_that_is_no_commit_is_refused() {
    let planted = Planted::new("lines-no-commit", &[("a.txt", "1\n")]);
    for id in ["--all", "main", "0123456789", ""] {
        let read = file_lines(
            &planted.vault(),
            Some(id.into()),
            Vec::new(),
            &[],
            &PageIndexes::default(),
        );
        assert!(read.is_err(), "{id}");
    }
}

#[cfg(unix)]
#[test]
fn a_mode_alone_has_no_lines() {
    use std::os::unix::fs::PermissionsExt;
    let planted = Planted::new("lines-mode", &[("a.sh", "1\n")]);
    let run = fs::Permissions::from_mode(0o755);
    fs::set_permissions(planted.work.join("a.sh"), run).unwrap();
    let why = |answer: Value| answer[0]["content"]["why"].clone();
    assert_eq!(why(planted.lines(None, &["a.sh"], &[])), "permissions");
    let commit = planted.commit_all("may run");
    assert_eq!(
        why(planted.lines(Some(&commit), &["a.sh"], &[])),
        "permissions"
    );
}

/// A config can change how Git prints a patch; the screen reads one form.
#[test]
fn the_persons_own_diff_settings_do_not_change_the_answer() {
    let planted = Planted::new("lines-config", &[("a.txt", &numbered(40))]);
    let text = numbered(40).replace("line 5\n", "\n\nfive\n");
    planted.write("a.txt", text.replace("line 14\n", ""));
    let before = planted.lines(None, &["a.txt"], &[]);
    for (key, value) in [
        ("diff.noprefix", "true"),
        ("diff.context", "0"),
        ("diff.interHunkContext", "20"),
        ("diff.suppressBlankEmpty", "true"),
        ("diff.wsErrorHighlight", "all"),
        ("color.ui", "always"),
        ("diff.external", "false"),
        ("core.quotePath", "true"),
    ] {
        planted.git(&["config", key, value]);
    }
    assert_eq!(planted.lines(None, &["a.txt"], &[]), before);
}

/// Git on a Mac composes the letters of a name it is given, and finds no such name then.
#[cfg(target_os = "macos")]
#[test]
fn a_name_committed_with_its_letters_apart_has_its_lines() {
    let apart = "\u{110c}\u{1175}\u{1103}\u{1169}.txt";
    let planted = Planted::unborn("lines-letters-apart");
    planted.git(&["config", "core.precomposeUnicode", "false"]);
    planted.write(apart, "one\ntwo\n");
    planted.commit_all("first");
    let first = planted.git(&["rev-parse", "HEAD"]);
    planted.git(&["config", "core.precomposeUnicode", "true"]);
    planted.write(apart, "one\n2\n");
    let row = planted.row(apart);
    assert_eq!(
        of(&row, &["added", "removed", "noTick"]),
        json!([1, 1, null])
    );
    let answer = planted.lines(None, &[apart], &[]);
    assert_eq!(signed(&answer[0]), [" one", "-two", "+2"]);
    let answer = planted.lines(Some(&first), &[apart], &[]);
    assert_eq!(signed(&answer[0]), ["+one", "+two"]);
}

/// The other side renamed the file, so our side of it is under a name that no commit of ours has.
#[test]
fn a_conflict_under_a_new_name_is_listed_with_its_lines() {
    let before = numbered(30);
    let planted = Planted::new("lines-renamed-conflict", &[("old.txt", &before)]);
    let line = |text: &str| before.replacen("2\n", text, 1);
    planted.git(&["switch", "-qc", "side"]);
    planted.git(&["mv", "old.txt", "new.txt"]);
    planted.write("new.txt", line("theirs\n"));
    planted.commit_all("theirs");
    planted.git(&["switch", "-q", "main"]);
    planted.write("old.txt", line("ours\n"));
    planted.commit_all("ours");
    assert!(!planted.tries(&["merge", "side"]), "the merge stops");
    let row = planted.row("new.txt");
    assert_eq!(
        of(&row, &["noTick", "added", "removed"]),
        json!(["conflict", 4, 0])
    );
    let answer = planted.lines(None, &["new.txt"], &[]);
    let signed = signed(&answer[0]);
    let added = signed.iter().filter(|line| line.starts_with('+'));
    let added: Vec<&String> = added.collect();
    assert_eq!(added.len(), 4, "{signed:?}");
    assert!(added.iter().any(|line| line.ends_with("theirs")));
}
