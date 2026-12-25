use std::path::{Path, PathBuf};

use super::FolderNames;
use crate::load::fake_mac::HOME;
use agents_at_work::plain_text::PlainText;

fn worktrees() -> Vec<(PathBuf, String)> {
    ["/work/repo", "/work/repo/.worktrees/main-5", HOME]
        .map(|folder| (PathBuf::from(folder), folder.to_string()))
        .to_vec()
}

fn shown(names: &[PlainText]) -> String {
    let names: Vec<&str> = names.iter().map(PlainText::text).collect();
    names.join("/")
}

fn named(folder: &str) -> String {
    let names = FolderNames {
        worktrees: &worktrees(),
        home: Some(Path::new(HOME)),
    };
    shown(&names.names(Path::new(folder)))
}

fn apart(folder: &str, others: &[&str]) -> Option<String> {
    let names = FolderNames {
        worktrees: &worktrees(),
        home: Some(Path::new(HOME)),
    };
    let others: Vec<&Path> = others.iter().map(Path::new).collect();
    names
        .names_apart(Path::new(folder), &others)
        .as_deref()
        .map(shown)
}

#[test]
fn a_folder_is_told_by_its_last_name_after_its_deepest_worktrees() {
    for (folder, name) in [
        ("/opt/storefront", "storefront"),
        ("/work/repo", "repo"),
        ("/work/repo/.worktrees/main-5", "main-5"),
        ("/work/repo/.worktrees/main-5/apps/web", "main-5/web"),
        // The home folder is a worktree here, and is not named for it.
        ("/Users/me/shop", "shop"),
    ] {
        assert_eq!(named(folder), name, "{folder}");
    }
}

#[test]
fn the_root_a_home_folder_and_a_temporary_folder_itself_name_nothing() {
    for folder in [
        "/",
        "/Users",
        "/Users/me",
        "/Users/someone",
        "/tmp",
        "/private/tmp",
        "/private/var/folders/ab/c1/T",
        "/var/folders/ab/c1",
    ] {
        assert_eq!(named(folder), "", "{folder}");
    }
    for (folder, name) in [
        ("/private/tmp/base", "base"),
        ("/private/var/folders/ab/c1/T/preview", "preview"),
    ] {
        assert_eq!(named(folder), name, "{folder}");
    }
}

#[test]
fn a_name_that_may_be_a_secret_or_tells_the_home_folder_is_not_shown() {
    let token = format!("/opt/ghp_{}", "a1".repeat(18));
    for folder in [
        token.as_str(),
        "/opt/API_TOKEN=x",
        "/opt/Me",
        "/private/tmp/agent/-Users-me-shop",
        "/opt/\u{200B}",
    ] {
        assert_eq!(named(folder), "", "{folder}");
    }
    assert_eq!(named(&format!("{token}/web")), "web");
}

#[test]
fn a_name_is_one_plain_line_cut_between_whole_characters() {
    assert_eq!(named("/opt/a\u{202E}b\u{7}c"), "abc");
    assert_eq!(named(&format!("/opt/{}", "x".repeat(200))), "x".repeat(40));
    let decomposed = "\u{1112}\u{1161}\u{11AB}";
    assert_eq!(
        named(&format!("/opt/{}", decomposed.repeat(20))),
        decomposed.repeat(20)
    );
    assert_eq!(named(&format!("/opt/{}", "한".repeat(60))), "한".repeat(40));
}

#[test]
fn folders_of_one_name_are_told_by_the_nearest_folder_above_that_differs() {
    for (folder, others, name) in [
        ("/opt/shop/web", vec!["/opt/blog/web"], Some("shop/web")),
        (
            "/opt/shop/apps/web",
            vec!["/opt/blog/apps/web"],
            Some("shop/web"),
        ),
        (
            "/work/repo/.worktrees/main-5/web",
            vec!["/work/repo/.worktrees/main-5/apps/web"],
            Some("main-5/web"),
        ),
        // Nothing above it may be named, and the other one's name tells them apart.
        ("/Users/me/web", vec!["/Users/me/blog/web"], None),
        (
            "/Users/me/blog/web",
            vec!["/Users/me/web"],
            Some("blog/web"),
        ),
        ("/opt/API_TOKEN=x/web", vec!["/opt/blog/web"], None),
    ] {
        assert_eq!(apart(folder, &others).as_deref(), name, "{folder}");
    }
}

#[test]
fn a_path_or_an_account_written_as_a_name_is_not_shown() {
    for folder in [
        "/work/projects/-Volumes-Work-shop",
        "/work/CloudStorage/Drive-me@example.com",
    ] {
        assert_eq!(named(folder), "", "{folder}");
    }
    for (folder, name) in [("/work/@shop", "@shop"), ("/work/shop-web", "shop-web")] {
        assert_eq!(named(folder), name, "{folder}");
    }
    let (mine, others) = (
        "/work/Drive-me@example.com/My Drive/notes",
        "/work/Drive-work@example.com/My Drive/notes",
    );
    assert_eq!(apart(mine, &[others]), None);
}
