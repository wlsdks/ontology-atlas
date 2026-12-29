use std::fs;

use super::*;

fn project(files: &[(&str, &str)]) -> tempfile::TempDir {
    let around = tempfile::tempdir().unwrap();
    for (path, text) in files {
        let path = around.path().join("project").join(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }
    around
}

fn read(around: &tempfile::TempDir) -> Result<Rules, NotRead> {
    Rules::read(&around.path().join("project"))
}

fn names(rules: &Rules) -> Vec<&str> {
    rules.files().map(|(path, _)| path).collect()
}

#[test]
fn everything_read_at_the_root_is_in_it_and_nothing_else() {
    let project = project(&[
        ("CLAUDE.md", "@AGENTS.md and @docs/style.md and @~/own.md"),
        ("AGENTS.md", "agents"),
        ("docs/style.md", "see @deeper/more.txt and @missing.md"),
        ("docs/deeper/more.txt", "more"),
        ("docs/unread.md", "unread"),
        (".claude/rules/a.md", "a, @../../docs/from-a-rule.md"),
        (".claude/rules/web/b.md", "---\npaths: src/**\n---\nb"),
        (".claude/rules/notes.txt", "no rule"),
        (
            ".claude/rules/atlas-version/CLAUDE.md",
            "a copy that lies there",
        ),
        (".claude/settings.json", "{}"),
        ("docs/from-a-rule.md", "brought in"),
        ("CLAUDE.local.md", "own"),
        ("src/AGENTS.md", "of a folder"),
    ]);
    let rules = read(&project).unwrap();
    assert_eq!(
        names(&rules),
        [
            ".claude/rules/a.md",
            ".claude/rules/web/b.md",
            "AGENTS.md",
            "CLAUDE.md",
            "docs/deeper/more.txt",
            "docs/from-a-rule.md",
            "docs/style.md",
        ]
    );
}

#[test]
fn agents_md_is_read_alone_only_without_a_claude_md() {
    let alone = project(&[("AGENTS.md", "agents")]);
    assert_eq!(names(&read(&alone).unwrap()), ["AGENTS.md"]);
    let beside = project(&[("AGENTS.md", "agents"), (".claude/CLAUDE.md", "claude")]);
    assert_eq!(names(&read(&beside).unwrap()), [".claude/CLAUDE.md"]);
}

#[test]
fn a_file_is_followed_as_deep_as_claude_code_does() {
    let project = project(&[
        ("CLAUDE.md", "@1.md"),
        ("1.md", "@2.md"),
        ("2.md", "@3.md"),
        ("3.md", "@4.md"),
        ("4.md", "@5.md"),
        ("5.md", "too deep"),
    ]);
    let rules = read(&project).unwrap();
    assert_eq!(names(&rules), ["1.md", "2.md", "3.md", "4.md", "CLAUDE.md"]);
}

#[test]
fn one_that_leads_outside_is_named_with_its_line() {
    let project = project(&[
        ("docs/a.md", "first\nthen @../../shared.md"),
        ("CLAUDE.md", "@docs/a.md @../nobody-there.md"),
        ("../shared.md", "shared"),
    ]);
    let found = read(&project).unwrap_err();
    assert_eq!(
        (found.file.as_str(), found.line, found.why),
        ("docs/a.md", Some(2), WhyNotRead::LeadsOutside)
    );
}

#[test]
fn a_secret_is_never_copied() {
    for secret in [".env.local", "keys/id_rsa", "secrets.md"] {
        let named = format!("@{secret}");
        let project = project(&[("CLAUDE.md", &named), (secret, "planted")]);
        assert_eq!(read(&project).unwrap_err().why, WhyNotRead::NamesASecret);
    }
}

#[test]
#[cfg(unix)]
fn a_link_is_followed_inside_the_project_only() {
    use std::os::unix::fs::symlink;
    let project = project(&[("AGENTS.md", "agents"), ("../out.md", "out")]);
    let root = project.path().join("project");
    symlink("AGENTS.md", root.join("CLAUDE.md")).unwrap();
    let rules = read(&project).unwrap();
    assert_eq!(rules.files().collect::<Vec<_>>(), [("CLAUDE.md", "agents")]);

    fs::create_dir_all(root.join(".claude/rules")).unwrap();
    symlink("../../../out.md", root.join(".claude/rules/out.md")).unwrap();
    let found = read(&project).unwrap_err();
    assert_eq!(
        (found.file.as_str(), found.why),
        (".claude/rules/out.md", WhyNotRead::LeadsOutside)
    );
}

#[test]
fn the_fingerprint_tells_a_moved_letter() {
    let one = |path: &str, text: &str| {
        Rules(BTreeMap::from([(path.to_owned(), text.to_owned())])).fingerprint()
    };
    assert_eq!(one("a", "bc"), one("a", "bc"));
    assert_ne!(one("a", "bc"), one("ab", "c"));
}
