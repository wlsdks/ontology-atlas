use super::*;

const FILES: [&str; 9] = [
    "docs/secret.md",
    "a/docs/secret.md",
    "docs/Other.md",
    "top.md",
    "a/top.md",
    "docs/deep/x.md",
    ".claude/rules/r.md",
    ".claude/rules/sub/s.md",
    "docs/target.md",
];

fn kept(pattern: &str) -> Vec<&'static str> {
    let locks = ReadLocks::of([pattern]);
    let files = FILES.into_iter();
    files
        .filter(|file| locks.keep(Path::new("/at/work"), file))
        .collect()
}

/// Each line is what Claude Code 2.1.358 did with the pattern in `permissions.deny`: `CLAUDE.md` brought these
/// files in, or they were rules, and a stand-in for the model wrote down which of them it was told.
#[test]
fn a_pattern_keeps_what_claude_code_was_seen_to_keep() {
    let below_docs = &[
        "docs/secret.md",
        "docs/Other.md",
        "docs/deep/x.md",
        "docs/target.md",
    ][..];
    let in_any_docs = &[
        "docs/secret.md",
        "a/docs/secret.md",
        "docs/Other.md",
        "docs/deep/x.md",
        "docs/target.md",
    ][..];
    let rows: [(&str, &[&str]); 34] = [
        ("docs/**", in_any_docs),
        ("./docs/**", in_any_docs),
        ("docs", in_any_docs),
        ("docs/", in_any_docs),
        ("/docs/**", below_docs),
        ("//at/work/docs/**", below_docs),
        ("secret.md", &["docs/secret.md", "a/docs/secret.md"]),
        ("./top.md", &["top.md", "a/top.md"]),
        ("top.md", &["top.md", "a/top.md"]),
        ("**/top.md", &["top.md", "a/top.md"]),
        ("/top.md", &["top.md"]),
        ("//at/*/top.md", &["top.md"]),
        ("//at/**/top.md", &["top.md", "a/top.md"]),
        ("*.md", &FILES),
        ("./*.md", &FILES),
        ("*", &FILES),
        ("**", &FILES),
        ("./DOCS/SECRET.MD", &["docs/secret.md"]),
        ("docs/other.md", &["docs/Other.md"]),
        ("docs/s[ae]cret.md", &["docs/secret.md"]),
        (
            "docs/*.md",
            &["docs/secret.md", "docs/Other.md", "docs/target.md"],
        ),
        (".claude/rules/sub/**", &[".claude/rules/sub/s.md"]),
        ("/**", &FILES),
        ("//**", &FILES),
        ("/*", &FILES),
        ("docs/**/x.md", &["docs/deep/x.md"]),
        ("docs/**/secret.md", &["docs/secret.md"]),
        ("docs/deep", &["docs/deep/x.md"]),
        ("docs/[!s]*.md", &["docs/secret.md"]),
        ("t?p.md", &["top.md", "a/top.md"]),
        ("[]d]ocs", &[]),
        ("docs/{secret,Other}.md", &[]),
        (" ./docs/** ", &[]),
        ("work/docs/**", &[]),
    ];
    for (pattern, files) in rows {
        assert_eq!(kept(pattern), files, "{pattern}");
    }
}

#[test]
fn nothing_takes_a_lock_back_and_an_odd_pattern_ends() {
    let locks = ReadLocks::of(["docs/**", "!docs/secret.md"]);
    assert!(locks.keep(Path::new("/at/work"), "docs/secret.md"));
    for pattern in ["", "/", "./", "//", "!", "docs/[", "docs/[]", "docs/\\"] {
        assert!(kept(pattern).is_empty(), "{pattern}");
    }
    let many = format!("{}b.md", "*a".repeat(200));
    let name = format!("{}.md", "a".repeat(400));
    assert!(!ReadLocks::of([many.as_str()]).keep(Path::new("/"), &name));
    for (pattern, name, is_kept) in [
        ("[a-c].md", "B.md", true),
        ("[^a-c].md", "d.md", false),
        ("a?c.md", "abc.md", true),
        ("a\\*c.md", "abc.md", false),
        ("a\\*c.md", "a*c.md", true),
    ] {
        let locks = ReadLocks::of([pattern]);
        assert_eq!(locks.keep(Path::new("/"), name), is_kept, "{pattern}");
    }
}
