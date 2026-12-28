//! What a press left set aside comes back, also beside what was written since. A list that somebody sent
//! along with a repository reaches nothing outside its folder.

use super::*;

const ASIDE: &str = ".atlas-set-aside";

/// As a press leaves it that ends between two files.
fn plant_list(repo: &Planted, lines: &[(&str, &str)], held: &[(usize, &str)]) {
    let mut list = b"1\0".to_vec();
    for (name, next) in lines {
        list.extend(format!("{name}\0{next}\0").bytes());
    }
    for kind in ["held", "next"] {
        fs::create_dir_all(repo.work.join(ASIDE).join(kind)).unwrap();
    }
    fs::write(repo.work.join(ASIDE).join("list"), list).unwrap();
    for (at, text) in held {
        repo.write(&format!("{ASIDE}/held/{at}"), text);
    }
}

#[test]
fn a_file_whose_place_was_taken_since_stands_beside_and_is_named_once() {
    let repo = Planted::new("aside-beside", &[("a.md", "a\n")]);
    plant_list(
        &repo,
        &[("문서/새 것.md", ""), ("b.md", "")],
        &[(0, "mine\n"), (1, "b\n")],
    );
    repo.write("문서/새 것.md", "newer\n");
    let Became::Done(StashMade::Refused { why }) = repo.stash_as(None) else {
        panic!("it was not refused");
    };
    let files = names(&["문서/새 것.md.atlas-kept"]);
    assert_eq!(why, BranchRefusal::LeftBeside { files });
    assert_eq!(repo.text("문서/새 것.md"), "newer\n");
    assert_eq!(repo.text("문서/새 것.md.atlas-kept"), "mine\n");
    assert_eq!(repo.text("b.md"), "b\n");
    assert!(!repo.work.join(ASIDE).exists());
    repo.stash();
}

#[cfg(unix)]
#[test]
fn a_list_that_came_with_a_repository_reaches_nothing_outside_or_in_gits_folder() {
    let repo = Planted::new("aside-sent", &[("a.md", "a\n")]);
    let outside = repo.dir.join("outside");
    fs::create_dir_all(&outside).unwrap();
    std::os::unix::fs::symlink(&outside, repo.work.join("link")).unwrap();
    let absolute = format!("{}/x", outside.display());
    let git = repo.everything().git;
    for name in [
        "../outside/x",
        &absolute,
        "link/x",
        ".git/hooks/x",
        ".GIT/config",
        "a/../../x",
    ] {
        plant_list(&repo, &[(name, "")], &[(0, "sent\n")]);
        let _ = repo.stash_as(None);
        assert_eq!(fs::read_dir(&outside).unwrap().count(), 0, "{name}");
        assert!(!repo.dir.join("x").exists(), "{name}");
        assert!(!repo.work.join(".git/hooks/x").exists(), "{name}");
        assert_eq!(repo.everything().git, git, "{name}");
        let _ = fs::remove_dir_all(repo.work.join(ASIDE));
    }
}

/// The folder, or a part of it, is a link to somewhere else.
#[cfg(unix)]
#[test]
fn a_link_for_atlas_own_folder_is_not_followed() {
    use std::os::unix::fs::symlink;
    for linked in ["", "held", "next"] {
        let repo = Planted::new("aside-link", &[("a.md", "a\n")]);
        let outside = repo.dir.join("outside");
        fs::create_dir_all(&outside).unwrap();
        for name in ["0", "list", ".gitignore"] {
            fs::write(outside.join(name), "theirs\n").unwrap();
        }
        plant_list(&repo, &[("new.md", "")], &[]);
        let folder = repo.work.join(ASIDE);
        let place = if linked.is_empty() {
            folder
        } else {
            folder.join(linked)
        };
        fs::remove_dir_all(&place).unwrap();
        symlink(&outside, &place).unwrap();
        repo.write("a.md", "edited\n");
        let _ = repo.stash_as(None);
        let is_whole = |name: &str| fs::read_to_string(outside.join(name)).unwrap() == "theirs\n";
        assert!(
            ["0", "list", ".gitignore"].into_iter().all(is_whole),
            "{linked:?}"
        );
        assert!(repo.texts().contains(&b"edited\n"[..]), "{linked:?}");
        assert!(!repo.work.join("new.md").exists(), "{linked:?}");
    }
}

#[cfg(unix)]
#[test]
fn a_file_the_disk_lets_nobody_move_is_named_and_nothing_is_changed() {
    use std::os::unix::fs::PermissionsExt;
    let repo = Planted::new("aside-fixed", &[("a.md", "a\n"), ("문서/b.md", "b\n")]);
    repo.write("a.md", "edited\n");
    repo.write("문서/새 것.md", "new\n");
    let fixed = repo.work.join("문서");
    let mode = |mode| fs::set_permissions(&fixed, fs::Permissions::from_mode(mode)).unwrap();
    mode(0o555);
    let why = repo.no_stash();
    mode(0o755);
    let files = names(&["문서/새 것.md"]);
    assert_eq!(why, BranchRefusal::Unmovable { files });
}

#[test]
fn nothing_is_put_aside_that_the_act_log_cannot_name() {
    let repo = with_changes("aside-unnoted");
    let before = repo.everything();
    let asked = ToStash {
        vault: repo.vault(),
        message: None,
    };
    let stashable = asked.read().unwrap();
    let went = asked.make(&a_turn(), &stashable, &|_| false);
    assert_eq!(went, Became::NotDone(BranchActFailure::NotRecorded));
    assert_eq!(repo.everything(), before);
}
