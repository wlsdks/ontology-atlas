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
    read_under(around, &[])
}

fn read_under(around: &tempfile::TempDir, locks: &[&str]) -> Result<Rules, NotRead> {
    let locks = ReadLocks::of(locks.iter().copied());
    Rules::read(&around.path().join("project"), &locks)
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
        Rules(BTreeMap::from([(
            path.to_owned(),
            Held::Text(text.to_owned()),
        )]))
        .fingerprint()
    };
    assert_eq!(one("a", "bc"), one("a", "bc"));
    assert_ne!(one("a", "bc"), one("ab", "c"));
}

#[test]
fn what_the_settings_keep_from_being_read_is_in_no_version() {
    let project = project(&[
        ("CLAUDE.md", "@docs/plan.md @docs/open.md @.env.local"),
        ("AGENTS.md", "agents"),
        ("docs/plan.md", "THE-PLAN @deeper.md"),
        ("docs/deeper.md", "deeper"),
        ("docs/open.md", "open"),
        (".env.local", "THE-KEY"),
        (".claude/rules/a.md", "a"),
        (".claude/rules/b.md", "b"),
    ]);
    let locks = ["docs/plan.md", ".claude/rules/b.md", ".env*"];
    let rules = read_under(&project, &locks).unwrap();
    assert_eq!(
        names(&rules),
        [".claude/rules/a.md", "CLAUDE.md", "docs/open.md"]
    );
    let rules = read_under(&project, &["CLAUDE.md"]).unwrap();
    assert_eq!(
        names(&rules),
        [".claude/rules/a.md", ".claude/rules/b.md", "AGENTS.md"],
        "as Claude Code falls back"
    );
}

#[test]
#[cfg(unix)]
fn a_lock_put_on_after_a_save_holds_for_the_copy_also_behind_a_link() {
    let project = project(&[
        ("CLAUDE.md", "@docs/plan.md"),
        ("docs/plan.md", "THE-PLAN"),
        ("docs/linked.md", "LINKED"),
        (".claude/rules/a.md", "a"),
    ]);
    let root = project.path().join("project");
    std::os::unix::fs::symlink("../../docs/linked.md", root.join(".claude/rules/l.md")).unwrap();
    let saved = read(&project).unwrap();
    assert_eq!(names(&saved).len(), 4);
    let kept = serde_json::to_string(&saved).unwrap();
    assert_eq!(serde_json::from_str::<Rules>(&kept).unwrap(), saved);
    let real = root.canonicalize().unwrap();
    let whole = format!("/{}/docs/**", real.display());
    for lock in ["/docs/**", "docs/**", &whole] {
        let locks = ReadLocks::of([lock]);
        assert_eq!(
            names(&saved.clone().that_may_be_read(&root, &locks)),
            [".claude/rules/a.md", "CLAUDE.md"],
            "{lock}"
        );
        assert_eq!(
            names(&Rules::read(&root, &locks).unwrap()),
            [".claude/rules/a.md", "CLAUDE.md"],
            "{lock}"
        );
    }
    fs::remove_file(root.join(".claude/rules/l.md")).unwrap();
    assert_eq!(
        names(&saved.that_may_be_read(&root, &ReadLocks::of(["docs/**"]))),
        [".claude/rules/a.md", "CLAUDE.md"],
        "the link is gone, and its text is not"
    );
}

#[test]
#[cfg(unix)]
fn every_version_that_is_saved_can_be_laid() {
    let project = project(&[
        ("CLAUDE.md", "@docs/style.md @docs/Style.md @DOCS/style.md"),
        ("docs/style.md", "style"),
    ]);
    let rules = read(&project).unwrap();
    assert_eq!(names(&rules), ["CLAUDE.md", "docs/style.md"]);
    let worktree = tempfile::tempdir().unwrap();
    crate::lay(worktree.path(), &rules).unwrap();

    let root = project.path().join("project");
    fs::write(root.join("CLAUDE.md"), "\n@.gitignore").unwrap();
    fs::write(root.join(".gitignore"), "target").unwrap();
    let refused = read(&project).unwrap_err();
    assert_eq!(
        (refused.line, refused.why),
        (Some(2), WhyNotRead::Unreadable)
    );
}
