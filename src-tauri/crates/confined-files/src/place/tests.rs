use std::fs;
use std::path::Path;

use super::{Place, is_one_repository};

fn is_one(one: &Path, other: &Path) -> bool {
    let is_one = Place::of(one).is_same(&Place::of(other));
    assert_eq!(is_one, Place::of(other).is_same(&Place::of(one)));
    is_one
}

#[test]
fn a_file_is_one_place_before_it_is_made_after_and_when_it_is_replaced() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("deep/New.md");
    let before = Place::of(&path);
    fs::create_dir(folder.path().join("deep")).unwrap();
    fs::write(&path, "one").unwrap();
    let made = Place::of(&path);
    assert!(before.is_same(&made), "its folder was made too");
    let next = folder.path().join("deep/next");
    fs::write(&next, "two").unwrap();
    fs::rename(&next, &path).unwrap();
    assert!(made.is_same(&Place::of(&path)));
    assert!(!is_one(&path, &folder.path().join("deep/Other.md")));
    assert!(!is_one(&path, &folder.path().join("New.md")));
}

#[test]
fn a_name_not_there_yet_is_one_in_every_case_and_normal_form() {
    let folder = tempfile::tempdir().unwrap();
    let at = |name: &str| folder.path().join(name);
    assert!(is_one(&at("New.md"), &at("new.md")));
    assert!(is_one(
        &at("\u{d55c}\u{ae00}.md"),
        &at("\u{1112}\u{1161}\u{11ab}\u{1100}\u{1173}\u{11af}.md")
    ));
    assert!(is_one(&at("gone/../new.md"), &at("new.md")));
    assert!(!is_one(&at("new.md"), &at("new.txt")));
}

#[test]
fn a_place_that_cannot_be_asked_for_is_every_place() {
    assert!(Place(Vec::new()).is_same(&Place::of(Path::new("/"))));
}

#[cfg(unix)]
#[test]
fn a_link_and_a_second_name_of_one_file_lead_to_its_place() {
    let folder = tempfile::tempdir().unwrap();
    let at = |name: &str| folder.path().join(name);
    fs::create_dir(at("real")).unwrap();
    std::os::unix::fs::symlink(at("real"), at("linked")).unwrap();
    assert!(is_one(&at("real/new.md"), &at("linked/new.md")));
    fs::write(at("one.md"), "").unwrap();
    fs::hard_link(at("one.md"), at("two.md")).unwrap();
    assert!(is_one(&at("one.md"), &at("two.md")));
}

/// The temporary folder lies below `/var`, which is a link to `/private/var`.
#[cfg(target_os = "macos")]
#[test]
fn each_real_path_macos_gives_a_folder_is_one_place() {
    let folder = tempfile::tempdir().unwrap();
    let real = fs::canonicalize(folder.path()).unwrap();
    let below_data = Path::new("/System/Volumes/Data").join(real.strip_prefix("/").unwrap());
    assert!(below_data.is_dir(), "{}", below_data.display());
    let without_private = Path::new("/").join(real.strip_prefix("/private").unwrap());
    for other in [below_data, without_private] {
        assert!(is_one(&real, &other), "{}", other.display());
        assert!(is_one(&real.join("new.md"), &other.join("new.md")));
    }
}

#[test]
fn every_worktree_of_a_repository_is_its_place() {
    let folder = tempfile::tempdir().unwrap();
    let [main, linked, other] = ["main", "linked", "other"].map(|name| folder.path().join(name));
    let own = main.join(".git/worktrees/linked");
    let empty = main.join("empty/.git");
    for made in [&own, &linked, &main.join("src"), &empty] {
        fs::create_dir_all(made).unwrap();
    }
    for git in [main.join(".git"), other.join(".git")] {
        for made in ["objects", "refs"] {
            fs::create_dir_all(git.join(made)).unwrap();
        }
        fs::write(git.join("HEAD"), "ref: refs/heads/main\n").unwrap();
    }
    fs::write(own.join("commondir"), "../..\n").unwrap();
    fs::write(linked.join(".git"), format!("gitdir: {}\n", own.display())).unwrap();
    let of = Place::of_repository(&main);
    for same in [
        &linked,
        &main.join("src"),
        &linked.join("gone"),
        &main.join("empty"),
    ] {
        assert!(
            of.is_same(&Place::of_repository(same)),
            "{}",
            same.display()
        );
    }
    assert!(!of.is_same(&Place::of_repository(&other)));

    for same in [&main, &linked, &main.join("src"), &main.join("empty")] {
        assert!(
            is_one_repository(&main, same, |_| true),
            "{}",
            same.display()
        );
        assert!(
            is_one_repository(same, &linked, |_| true),
            "{}",
            same.display()
        );
    }
    let outside = folder.path().join("outside");
    fs::create_dir(&outside).unwrap();
    for not in [&other, &outside, &linked.join("gone")] {
        assert!(
            !is_one_repository(&main, not, |_| true),
            "{}",
            not.display()
        );
        assert!(
            !is_one_repository(not, &main, |_| true),
            "{}",
            not.display()
        );
    }
    assert!(
        !is_one_repository(&outside, &outside, |_| true),
        "no repository holds it"
    );
}

/// Whoever wrote the repository wrote these paths, and one may name another computer.
#[test]
fn a_path_a_repository_holds_is_looked_at_only_where_that_is_allowed() {
    let folder = tempfile::tempdir().unwrap();
    let base = crate::real_path(folder.path()).unwrap();
    let [main, linked, away] = ["main", "linked", "away"].map(|name| base.join(name));
    for made in ["objects", "refs"] {
        fs::create_dir_all(away.join(made)).unwrap();
    }
    fs::write(away.join("HEAD"), "ref: refs/heads/main\n").unwrap();
    for (top, holds) in [(&main, "gitdir: ../away\n"), (&linked, "gitdir: own\n")] {
        fs::create_dir(top).unwrap();
        fs::write(top.join(".git"), holds).unwrap();
    }
    fs::create_dir(linked.join("own")).unwrap();
    fs::write(linked.join("own/commondir"), "../../away\n").unwrap();
    assert!(is_one_repository(&main, &linked, |_| true));
    let stays_near = |path: &Path| !path.components().any(|part| part.as_os_str() == "away");
    for top in [&main, &linked] {
        assert!(is_one_repository(top, top, |_| true));
        assert!(
            !is_one_repository(top, top, stays_near),
            "{}",
            top.display()
        );
    }
    // One inside another stays its own, also where nobody looks.
    let inner = linked.join("inner");
    fs::create_dir(&inner).unwrap();
    fs::write(inner.join(".git"), "gitdir: ../../gone\n").unwrap();
    let stays_in = |path: &Path| !path.components().any(|part| part.as_os_str() == "gone");
    assert!(!is_one_repository(&inner, &linked, stays_in));
}

#[cfg(unix)]
#[test]
fn a_folder_that_cannot_be_read_is_not_said_to_be_of_the_same_repository() {
    use std::os::unix::fs::PermissionsExt;
    let folder = tempfile::tempdir().unwrap();
    let main = folder.path().join("main");
    let git = main.join(".git");
    for made in ["objects", "refs"] {
        fs::create_dir_all(git.join(made)).unwrap();
    }
    fs::write(git.join("HEAD"), "ref: refs/heads/main\n").unwrap();
    assert!(is_one_repository(&main, &main, |_| true));
    let allow = |mode| fs::set_permissions(&git, fs::Permissions::from_mode(mode)).unwrap();
    allow(0o000);
    let is_unreadable = fs::read_dir(&git).is_err();
    let answer = is_one_repository(&main, &main, |_| true);
    allow(0o755);
    assert!(!is_unreadable || !answer);
}
