//! What a press left set aside comes back, also beside what was written since, and is told. A list that somebody sent
//! along with a repository reaches nothing outside its folder.

use super::recovering::FoundAside;
use super::*;

const ASIDE: &str = ".atlas-set-aside";

fn mark(text: &str) -> String {
    format!("f{}", confined_files::sha256_hex(text.as_bytes()))
}

/// As a press leaves it that ends between two files: `held` are the files it had moved by then, each a
/// name and its text.
pub(super) fn plant_press(repo: &Planted, stash: &str, held: &[(&str, &str)]) {
    let here = repo.here();
    let (branch, commit) = (here.branch.unwrap(), here.head.unwrap());
    let mut list = format!("2\0{branch}\0{commit}\0{stash}\0");
    let made = repo.work.join(ASIDE).join("1");
    for kind in ["held", "next"] {
        fs::create_dir_all(made.join(kind)).unwrap();
    }
    for (at, (name, text)) in held.iter().enumerate() {
        list.push_str(&format!("{name}\0{}\0\0", mark(text)));
        fs::write(made.join("held").join(at.to_string()), text).unwrap();
    }
    fs::write(made.join("list"), list).unwrap();
    fs::write(repo.work.join(ASIDE).join(".gitignore"), "*\n").unwrap();
}

/// As a press leaves it that ends while it deletes.
fn plant_cleared(repo: &Planted, stash: &str, held: &[(&str, &str)]) {
    plant_press(repo, stash, held);
    let made = repo.work.join(ASIDE).join("1");
    fs::rename(made.join("list"), made.join("cleared")).unwrap();
}

pub(super) fn found(repo: &Planted) -> FoundAside {
    let Became::Done(StashMade::Refused { why }) = repo.stash_as(None) else {
        panic!("it was not refused");
    };
    let BranchRefusal::FoundAside { found } = why else {
        panic!("{why:?}");
    };
    found
}

#[test]
fn what_a_press_left_goes_back_or_beside_and_is_told_once() {
    let repo = Planted::new("aside-beside", &[("a.md", "a\n")]);
    plant_press(
        &repo,
        "",
        &[
            ("문서/새 것.md", "mine\n"),
            ("b.md", "b\n"),
            ("c.md", "same\n"),
        ],
    );
    repo.write("문서/새 것.md", "newer\n");
    repo.write("c.md", "same\n");
    let as_told = FoundAside {
        back: names(&["b.md"]),
        beside: names(&["문서/새 것.md.atlas-kept"]),
        ..FoundAside::default()
    };
    assert_eq!(found(&repo), as_told);
    assert_eq!(repo.text("문서/새 것.md"), "newer\n");
    assert_eq!(repo.text("문서/새 것.md.atlas-kept"), "mine\n");
    assert_eq!(repo.text("b.md"), "b\n");
    assert!(!repo.work.join(ASIDE).exists());
    repo.stash();
}

/// Where the ending does not fit behind a name, the folder of the file still says where it was.
#[test]
fn a_name_that_leaves_no_room_for_an_ending_still_gets_a_place() {
    let long = "n".repeat(250);
    let repo = Planted::new("aside-long-name", &[("a.md", "a\n")]);
    plant_press(&repo, "", &[(&format!("문서/{long}"), "mine\n")]);
    repo.write(&format!("문서/{long}"), "newer\n");
    assert_eq!(found(&repo).beside, names(&["문서/atlas-kept"]));
    assert_eq!(repo.text("문서/atlas-kept"), "mine\n");
}

#[test]
fn on_another_branch_nothing_goes_into_the_folder() {
    let repo = Planted::new("aside-moved", &[("a.md", "a\n")]);
    plant_press(&repo, "", &[("문서/새 것.md", "mine\n")]);
    repo.git(&["switch", "-q", "-c", "다른-가지"]);
    let kept = names(&[".atlas-set-aside/1/kept/문서/새 것.md"]);
    let as_told = FoundAside {
        kept: kept.clone(),
        ..FoundAside::default()
    };
    assert_eq!(found(&repo), as_told);
    assert_eq!(repo.text(&kept[0]), "mine\n");
    assert!(!repo.work.join("문서").exists());
    assert_eq!(repo.git(&["status", "--porcelain"]), "");
    // It stays there, and in nobody's way.
    repo.write("a.md", "edited\n");
    repo.stash();
    assert_eq!(repo.text(&kept[0]), "mine\n");
}

#[test]
fn on_another_branch_a_stash_that_holds_all_of_it_is_named_and_no_copy_stays() {
    let repo = Planted::new("aside-moved-stash", &[("a.md", "a\n")]);
    repo.write("a.md", "mine\n");
    let stash = repo.stash();
    plant_press(&repo, &stash, &[("a.md.new", "mine\n")]);
    repo.commit(&[]);
    let as_told = FoundAside {
        stashes: vec![stash.clone()],
        ..FoundAside::default()
    };
    assert_eq!(found(&repo), as_told);
    assert!(!repo.work.join(ASIDE).exists());
    assert_eq!(repo.stashes(), [stash]);
}

/// The copies are all there is then, wherever a crash left them.
#[test]
fn copies_whose_stash_was_dropped_go_back_and_are_named() {
    for moves_on in [false, true] {
        let repo = Planted::new("aside-dropped-later", &[("a.md", "a\n")]);
        repo.write("a.md", "mine\n");
        let stash = repo.stash();
        plant_cleared(
            &repo,
            &stash,
            &[("a.md", "mine\n"), ("문서/새 것.md", "new\n")],
        );
        fs::remove_file(repo.work.join("a.md")).unwrap();
        repo.git(&["stash", "drop", "-q"]);
        if moves_on {
            repo.git(&["switch", "-q", "-c", "다른-가지"]);
        }
        let all = ["a.md", "문서/새 것.md"];
        let mut found = found(&repo);
        found.kept.sort_unstable();
        if moves_on {
            let kept = all.map(|name| format!("{ASIDE}/1/kept/{name}"));
            assert_eq!((found.back, &found.kept[..]), (Vec::new(), &kept[..]));
            assert_eq!(repo.text(&kept[0]), "mine\n");
        } else {
            assert_eq!((found.back, found.kept), (names(&all), Vec::new()));
            assert_eq!(repo.text("a.md"), "mine\n");
            assert_eq!(repo.text("문서/새 것.md"), "new\n");
        }
    }
}

/// Another Atlas ended between the look and the press, and its stash was dropped.
#[test]
fn a_press_deletes_no_copy_that_another_one_left() {
    let repo = Planted::new("aside-beside-another", &[("a.md", "a\n")]);
    repo.write("a.md", "mine\n");
    let asked = ToStash {
        vault: repo.work.as_path().into(),
        message: None,
    };
    let _scope = granted_vault::EnforcedScope::as_the_app(&repo.work, &[]);
    let Ok(stashable) = asked.read() else {
        panic!("nothing stands against it");
    };
    plant_cleared(&repo, &"0".repeat(40), &[("b.md", "b\n")]);
    let went = asked.make(&a_turn(), &stashable, &|_| true);
    assert!(
        matches!(went, Became::Done(StashMade::Made { .. })),
        "{went:?}"
    );
    assert_eq!(found(&repo).back, names(&["b.md"]));
    assert_eq!(repo.text("b.md"), "b\n");
}

/// The Finder leaves files of its own in every folder it shows.
#[test]
fn a_file_of_another_program_in_atlas_folder_stops_nothing() {
    let repo = Planted::new("aside-stray", &[("a.md", "a\n")]);
    plant_press(&repo, "", &[("b.md", "b\n")]);
    for stray in ["", "1/", "1/held/", "1/next/"] {
        repo.write(&format!("{ASIDE}/{stray}.DS_Store"), "finder");
    }
    assert_eq!(found(&repo).back, names(&["b.md"]));
    for _ in 0..2 {
        repo.write("b.md", "again\n");
        repo.stash();
        assert_eq!(repo.git(&["status", "--porcelain"]), "");
    }
}

/// Another press holds the lock, as one of a second Atlas does.
#[test]
fn a_look_waits_for_a_press_at_work_and_then_touches_nothing() {
    let repo = Planted::new("aside-busy", &[("a.md", "a\n")]);
    plant_press(&repo, "", &[("b.md", "b\n")]);
    let before = repo.everything();
    let alone = set_aside::Alone::enter(&repo.work).unwrap();
    let went = repo.stash_as(None);
    assert_eq!(went, Became::NotDone(BranchActFailure::Busy));
    assert_eq!(repo.everything(), before);
    drop(alone);
    assert_eq!(found(&repo).back, names(&["b.md"]));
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
        ".git\u{200c}/hooks/x",
        ".git. /hooks/x",
        ".git::$INDEX_ALLOCATION/hooks/x",
        "git~1/hooks/x",
    ] {
        plant_press(&repo, "", &[(name, "sent\n")]);
        let _ = repo.one("").top();
        assert_eq!(fs::read_dir(&outside).unwrap().count(), 0, "{name}");
        assert!(!repo.dir.join("x").exists(), "{name}");
        assert!(!repo.work.join(".git/hooks/x").exists(), "{name}");
        assert_eq!(repo.everything().git, git, "{name}");
        if name.starts_with(".git") || name.starts_with("git~") {
            // Such a list is passed over whole, so the file is where it was.
            assert!(repo.work.join(ASIDE).join("1/held/0").exists(), "{name}");
        }
        let _ = fs::remove_dir_all(repo.work.join(ASIDE));
    }
}

/// The folder, or a part of it, or the lock is a link to somewhere else.
#[cfg(unix)]
#[test]
fn a_link_for_atlas_own_folder_is_not_followed() {
    use std::os::unix::fs::symlink;
    for linked in ["", "1", "1/held", "1/next"] {
        let repo = Planted::new("aside-link", &[("a.md", "a\n")]);
        let outside = repo.dir.join("outside");
        fs::create_dir_all(&outside).unwrap();
        for name in ["0", "1", "list", ".gitignore"] {
            fs::write(outside.join(name), "theirs\n").unwrap();
        }
        plant_press(&repo, "", &[("new.md", "")]);
        fs::remove_file(repo.work.join(ASIDE).join("1/held/0")).unwrap();
        let folder = repo.work.join(ASIDE);
        let place = match linked {
            "" => folder,
            part => folder.join(part),
        };
        fs::remove_dir_all(&place).unwrap();
        symlink(&outside, &place).unwrap();
        repo.write("a.md", "edited\n");
        let _ = repo.stash_as(None);
        let is_whole = |name: &str| fs::read_to_string(outside.join(name)).unwrap() == "theirs\n";
        assert!(
            ["0", "1", "list", ".gitignore"].into_iter().all(is_whole),
            "{linked:?}"
        );
        assert!(repo.texts().contains(&b"edited\n"[..]), "{linked:?}");
        assert!(!repo.work.join("new.md").exists(), "{linked:?}");
    }
    let repo = Planted::new("aside-lock-link", &[("a.md", "a\n")]);
    let outside = repo.dir.join("outside");
    symlink(&outside, repo.work.join(".git/atlas-set-aside.lock")).unwrap();
    repo.write("a.md", "edited\n");
    let went = repo.stash_as(None);
    assert_eq!(went, Became::NotDone(BranchActFailure::LockUnusable));
    assert!(!outside.exists());
}

#[test]
fn a_name_that_only_looks_like_gits_own_folder_comes_back() {
    let repo = Planted::new("aside-names", &[("a.md", "a\n")]);
    let all = [
        "저장소.git",
        "git~notes.md",
        " .git.메모",
        ".gitignore 사본",
        "메모.git/안.md",
    ];
    let held = all.map(|name| (name, name));
    plant_press(&repo, "", &held);
    assert_eq!(found(&repo).back, names(&all));
    for name in all {
        assert_eq!(repo.text(name), name);
    }
}

/// A press that ended before it cleared the folder, whose stash was brought back in a terminal since.
#[test]
fn a_press_of_which_nothing_is_left_to_say_is_not_told() {
    let repo = Planted::new("aside-nothing", &[("a.md", "a\n")]);
    plant_press(&repo, "", &[("a.md", "mine\n")]);
    fs::remove_file(repo.work.join(ASIDE).join("1/held/0")).unwrap();
    repo.write("b.md", "new\n");
    repo.stash();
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
