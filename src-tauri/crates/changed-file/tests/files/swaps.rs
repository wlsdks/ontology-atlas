#![expect(clippy::unwrap_used, reason = "a test fails by panicking")]

//! A file or a folder on the way that another program replaces while it is read.
use std::fs;
use std::os::unix::fs::{PermissionsExt, symlink};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use changed_file::{Changed, FileRead, SecretRules};
use serde_json::json;

use crate::shop::{
    PLANTED, RULES, Shop, git, names_secret, sent_without_secret, why_withheld, write,
};

/// A task whose `folder/a.ts` changed, and a folder outside with a secret of the same name.
fn shop_beside_a_secret() -> Shop {
    let shop = Shop::with(&[("folder/a.ts", b"one\n")]);
    write(shop.task(), "folder/a.ts", b"two\n");
    write(
        &shop.root,
        "outside/a.ts",
        format!("{PLANTED}\n").as_bytes(),
    );
    shop
}

fn link_the_file(shop: &Shop) {
    fs::remove_file(shop.task().join("folder/a.ts")).unwrap();
    symlink(
        shop.root.join("outside/a.ts"),
        shop.task().join("folder/a.ts"),
    )
    .unwrap();
}

fn link_the_folder(shop: &Shop) {
    fs::rename(shop.task().join("folder"), shop.root.join("aside")).unwrap();
    symlink(shop.root.join("outside"), shop.task().join("folder")).unwrap();
}

#[test]
fn a_link_is_named_and_neither_its_text_nor_its_target_is_told() {
    let shop = Shop::with(&[("was a file", b"one\n"), ("kept", b"one\n")]);
    let task = shop.task();
    let secret = shop.root.join(PLANTED);
    fs::write(&secret, PLANTED).unwrap();
    fs::remove_file(task.join("was a file")).unwrap();
    symlink(&secret, task.join("was a file")).unwrap();
    symlink(&secret, task.join("new")).unwrap();
    for name in ["was a file", "new"] {
        assert_eq!(why_withheld(&shop.read(name)), "link", "{name}");
    }
    git(task, &["add", "-A"]);
    assert_eq!(why_withheld(&shop.read("new")), "link");
}

#[test]
fn a_link_that_became_a_file_or_went_is_named_alone() {
    let shop = Shop::with(&[]);
    symlink(PLANTED, shop.main().join("link")).unwrap();
    git(&shop.main(), &["add", "-A"]);
    git(&shop.main(), &["commit", "-qm", "link"]);
    git(shop.task(), &["merge", "-q", "--ff-only", "main"]);
    fs::remove_file(shop.task().join("link")).unwrap();
    assert_eq!(why_withheld(&shop.read("link")), "link");
    write(shop.task(), "link", b"one\n");
    assert_eq!(why_withheld(&shop.read("link")), "link");
}

/// The names were judged and Git has listed the file; then it is a link.
#[test]
fn a_link_put_there_after_the_check_is_not_followed() {
    for swap in [link_the_file, link_the_folder] {
        let shop = shop_beside_a_secret();
        let swapped = AtomicBool::new(false);
        let of_name = |name: &str| {
            if !swapped.swap(true, Ordering::SeqCst) {
                swap(&shop);
            }
            names_secret(name)
        };
        let rules = SecretRules {
            of_name: &of_name,
            ..RULES
        };
        let sent = sent_without_secret(&shop.read_by("folder/a.ts", rules));
        assert_eq!(sent["file"]["shows"]["why"], "link", "{sent}");
    }
}

/// The text was read and is thrown away, since what was judged last is another file.
#[test]
fn a_link_put_there_after_the_read_takes_the_rows_back() {
    for swap in [link_the_file, link_the_folder] {
        let shop = shop_beside_a_secret();
        let swapped = AtomicBool::new(false);
        let of_origin = |changed: &Changed<'_>| {
            if !swapped.swap(true, Ordering::SeqCst) {
                assert_eq!(changed.text, Some(&b"two\n"[..]));
                swap(&shop);
            }
            None
        };
        let rules = SecretRules {
            of_origin: &of_origin,
            ..RULES
        };
        let sent = sent_without_secret(&shop.read_by("folder/a.ts", rules));
        // Behind a folder that is a link Git has no file, and what it had is all that is told.
        let file = &sent["file"];
        let is_named_alone = file["shows"]["why"] == "link" || file["how"]["kind"] == "deleted";
        assert!(
            is_named_alone && !sent.to_string().contains("two"),
            "{sent}"
        );
    }
}

/// Runs `body` before and `after` after each `git diff` for a patch, in place of the person's Git.
fn with_git_that(shop: &mut Shop, body: &str, after: &str) {
    let real = std::env::split_paths(&std::env::var_os("PATH").unwrap())
        .map(|folder| folder.join("git"))
        .find(|git| git.is_file())
        .unwrap();
    let real = real.display();
    let script = format!(
        "#!/bin/sh\ncase \" $* \" in *' -p '*) {body}; '{real}' \"$@\"; code=$?; {after}; \
         exit $code;; esac\nexec '{real}' \"$@\"\n"
    );
    write(&shop.root, "bin/git", script.as_bytes());
    let git = shop.root.join("bin/git");
    fs::set_permissions(git, fs::Permissions::from_mode(0o755)).unwrap();
    let path = std::env::var("PATH").unwrap();
    let bin = shop.root.join("bin");
    shop.with_variable("PATH", format!("{}:{path}", bin.display()));
}

/// Git reads the disk itself. What it finds behind a link gives numbers that do not fit the text.
#[test]
fn what_git_reads_through_a_link_swapped_in_and_out_is_no_text() {
    let mut shop = shop_beside_a_secret();
    write(
        &shop.root,
        "outside/a.ts",
        format!("{PLANTED}\none\n").as_bytes(),
    );
    let (task, root) = (shop.task().to_path_buf(), shop.root.clone());
    let quoted = |path: &Path| format!("'{}'", path.display());
    let [folder, aside, outside, seen] = [
        task.join("folder"),
        root.join("aside"),
        root.join("outside"),
        root.join("seen"),
    ]
    .map(|path| quoted(&path));
    with_git_that(
        &mut shop,
        &format!("mv {folder} {aside}; ln -s {outside} {folder}; cat {folder}/a.ts > {seen}"),
        &format!("rm {folder}; mv {aside} {folder}"),
    );
    let answer = shop.read("folder/a.ts");
    let sent = sent_without_secret(&answer);
    assert!(
        fs::read_to_string(root.join("seen"))
            .unwrap()
            .contains(PLANTED)
    );
    assert_ne!(sent["file"]["shows"]["kind"], "rows", "{sent}");
}

#[test]
fn a_file_written_at_every_look_says_that_it_keeps_changing() {
    let shop = shop_beside_a_secret();
    let file = shop.task().join("folder/a.ts");
    let looks = std::sync::atomic::AtomicUsize::new(0);
    let of_origin = |_: &Changed<'_>| {
        let look = looks.fetch_add(1, Ordering::SeqCst);
        fs::write(&file, format!("written {}\n", "x".repeat(look))).unwrap();
        None
    };
    let rules = SecretRules {
        of_origin: &of_origin,
        ..RULES
    };
    let answer = shop.read_by("folder/a.ts", rules);
    assert!(matches!(answer, FileRead::KeepsChanging), "{answer:?}");
    assert_eq!(looks.load(Ordering::SeqCst), 3);
}

/// Another program swaps the file for a link and back all the while.
#[test]
fn no_text_from_behind_a_link_comes_out_of_many_swaps() {
    let shop = shop_beside_a_secret();
    let (file, other) = (shop.task().join("folder/a.ts"), shop.root.join("other"));
    let link = shop.root.join("link");
    let is_over = AtomicBool::new(false);
    std::thread::scope(|scope| {
        scope.spawn(|| {
            while !is_over.load(Ordering::SeqCst) {
                symlink(shop.root.join("outside/a.ts"), &link).unwrap();
                fs::rename(&link, &file).unwrap();
                fs::write(&other, "two\n").unwrap();
                fs::rename(&other, &file).unwrap();
            }
        });
        let answers: Vec<_> = (0..25)
            .map(|_| serde_json::to_string(&shop.read("folder/a.ts")).unwrap())
            .collect();
        is_over.store(true, Ordering::SeqCst);
        for sent in answers {
            assert!(!sent.contains(PLANTED), "{sent}");
        }
    });
}

#[test]
fn a_folder_or_a_repository_in_the_files_place_is_no_text() {
    let shop = Shop::with(&[]);
    let inner = shop.task().join("inner");
    test_git_settings::repository(&inner, &test_git_settings::TESTER);
    write(&inner, "a.ts", b"one\n");
    git(&inner, &["add", "-A"]);
    git(&inner, &["commit", "-qm", "theirs"]);
    git(
        shop.task(),
        &["-c", "advice.addEmbeddedRepo=false", "add", "inner"],
    );
    assert_eq!(why_withheld(&shop.read("inner")), json!("not-a-file"));
}
