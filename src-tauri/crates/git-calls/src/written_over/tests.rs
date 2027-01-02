use super::*;
use crate::test_support::Scratch;

const USUAL: &str = "+refs/heads/*:refs/remotes/origin/*";

/// On `main`, which follows origin's, with `mine` that no remote has. Its origin is a folder beside it.
fn cloned(name: &str) -> Scratch {
    let scratch = Scratch::new(name);
    let origin = scratch.work.with_file_name("origin.git");
    scratch.git(&["clone", "-q", "--bare", ".", &origin.to_string_lossy()]);
    scratch.git(&["remote", "add", "origin", &origin.to_string_lossy()]);
    scratch.git(&["fetch", "-q", "origin"]);
    scratch.git(&["branch", "-q", "--set-upstream-to=origin/main", "main"]);
    scratch.git(&["branch", "mine"]);
    scratch
}

fn place(scratch: &Scratch) -> Option<String> {
    let found = leads_over_branches(&scratch.work, None).unwrap();
    let named = leads_over_branches(&scratch.work, Some("origin")).unwrap();
    assert_eq!(found, named);
    found
}

#[test]
fn a_usual_clone_and_what_people_add_to_it_is_fetched() {
    let scratch = cloned("fetch-usual");
    assert_eq!(place(&scratch), None);
    for added in [
        "+refs/pull/*/head:refs/remotes/origin/pr/*",
        "+refs/tags/*:refs/tags/*",
        "+refs/notes/*:refs/notes/*",
        "+refs/heads/main",
        "^refs/heads/draft/*",
        // It only moves on, and Git fetches nothing where origin lacks it.
        "refs/heads/mine:refs/heads/mine",
        "mine:mine",
    ] {
        scratch.git(&["config", "--add", "remote.origin.fetch", added]);
        assert_eq!(place(&scratch), None, "{added}");
    }
    scratch.git(&["config", "fetch.all", "false"]);
    assert_eq!(place(&scratch), None);
}

#[test]
fn a_setting_that_leads_over_branches_is_named() {
    for spec in [
        "+refs/heads/*:refs/heads/*",
        "refs/heads/*:refs/heads/*",
        "+refs/*:refs/*",
        "+refs/heads/team/*:refs/heads/team/*",
        "+refs/heads/main:refs/heads/mine",
        "+main:mine",
        "+main:heads/mine",
    ] {
        let scratch = cloned("fetch-setting");
        scratch.git(&["config", "--add", "remote.origin.fetch", spec]);
        assert_eq!(
            place(&scratch).as_deref(),
            Some("remote.origin.fetch"),
            "{spec}"
        );
    }
}

/// Git asks the remote of the open branch alone, unless it is told to ask all.
#[test]
fn another_remote_counts_where_it_is_asked_too() {
    let scratch = cloned("fetch-others");
    scratch.git(&[
        "config",
        "remote.Backup.1.fetch",
        "+refs/heads/*:refs/heads/*",
    ]);
    assert_eq!(place(&scratch), None);
    scratch.git(&["config", "fetch.all", "true"]);
    let over = leads_over_branches(&scratch.work, None).unwrap();
    assert_eq!(over.as_deref(), Some("remote.Backup.1.fetch"));
    scratch.git(&["config", "--unset", "fetch.all"]);
    scratch.git(&["config", "branch.main.remote", "Backup.1"]);
    let over = leads_over_branches(&scratch.work, None).unwrap();
    assert_eq!(over.as_deref(), Some("remote.Backup.1.fetch"));
    assert_eq!(leads_over_branches(&scratch.work, Some("origin")), Ok(None));
}

/// Git itself passes over such a name only where a pattern leads to it.
#[test]
fn a_name_of_origins_that_stands_for_a_branch_is_named_where_git_would_write_it() {
    let scratch = cloned("fetch-symbolic");
    let name = "refs/remotes/origin/main";
    scratch.git(&["symbolic-ref", name, "refs/heads/mine"]);
    assert_eq!(place(&scratch), None);
    let one = format!("+refs/heads/main:{name}");
    scratch.git(&["config", "remote.origin.fetch", &one]);
    assert_eq!(place(&scratch).as_deref(), Some(name));
    scratch.git(&["symbolic-ref", name, "refs/remotes/origin/other"]);
    assert_eq!(place(&scratch), None);
}

#[cfg(unix)]
#[test]
fn a_link_to_branches_is_named_and_any_other_is_not() {
    use std::os::unix::fs::symlink;
    let scratch = cloned("fetch-linked");
    let git = scratch.work.join(".git");
    let origins = git.join("refs/remotes/origin");
    let team = origins.join("team");
    symlink("../../heads", &team).unwrap();
    assert_eq!(
        place(&scratch).as_deref(),
        Some(".git/refs/remotes/origin/team")
    );
    fs::remove_file(&team).unwrap();
    symlink("../../tags", &team).unwrap();
    assert_eq!(place(&scratch), None);

    fs::remove_dir_all(&origins).unwrap();
    symlink("../heads", &origins).unwrap();
    assert_eq!(place(&scratch).as_deref(), Some(".git/refs/remotes/origin"));

    // As `git-new-workdir` shares them: each name still lies where it belongs.
    fs::remove_file(&origins).unwrap();
    let shared = scratch.work.with_file_name("shared");
    fs::rename(git.join("refs"), &shared).unwrap();
    symlink(&shared, git.join("refs")).unwrap();
    assert_eq!(place(&scratch), None);
}

/// Git writes the note of a fetch through a link, over whatever it leads to.
#[cfg(unix)]
#[test]
fn a_note_of_the_fetch_that_leads_to_a_branch_is_named() {
    let scratch = cloned("fetch-note");
    let note = scratch.work.join(".git/FETCH_HEAD");
    drop(fs::remove_file(&note));
    std::os::unix::fs::symlink("refs/heads/mine", &note).unwrap();
    assert_eq!(place(&scratch).as_deref(), Some(".git/FETCH_HEAD"));
}

#[test]
fn a_former_head_is_named_with_what_it_stands_for() {
    let scratch = cloned("former-head");
    assert_eq!(noted_over(&scratch.work), Ok(None));
    scratch.git(&["update-ref", "ORIG_HEAD", "HEAD"]);
    assert_eq!(noted_over(&scratch.work), Ok(None));
    scratch.git(&["symbolic-ref", "ORIG_HEAD", "refs/heads/team/mine"]);
    let refused = refuse_noted_over(&scratch.work).unwrap_err();
    assert_eq!(
        refused,
        "former-head-is-branch: .git/ORIG_HEAD -> team/mine"
    );
}

/// The refspecs Git made for the clone, so that the cases above start from what a person has.
#[test]
fn the_usual_setting_is_the_one_git_writes() {
    let scratch = cloned("fetch-written");
    assert_eq!(
        scratch.git(&["config", "--get", "remote.origin.fetch"]),
        USUAL
    );
}
