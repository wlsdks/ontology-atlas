use std::fs;
use std::path::Path;
use std::process::Command;
use std::time::{Duration, Instant};

use atlas_contract::Budget;

use super::listed::{listed, walked};
use super::{MISSED_AGAIN_AFTER, NAMES_SHOWN, NamedFiles, ranked};

const NFD_NAME: &str = "\u{1112}\u{1161}\u{11ab}\u{1100}\u{1173}\u{11af}.md";
const NFC_NAME: &str = "\u{d55c}\u{ae00}.md";

fn budget() -> Budget {
    Budget::of(Duration::from_secs(20))
}

fn plant(folder: &Path, names: &[&str]) {
    for name in names {
        let file = folder.join(name);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, "x").unwrap();
    }
}

fn git(folder: &Path, args: &[&str]) {
    let ended = Command::new("git").args(args).current_dir(folder).output();
    assert!(ended.unwrap().status.success(), "git {args:?}");
}

fn best(names: &[&str], typed: &str) -> Vec<String> {
    let names: Vec<String> = names.iter().map(|&name| name.to_owned()).collect();
    ranked::best(&names, typed).map(str::to_owned).collect()
}

#[test]
fn a_name_that_begins_so_comes_before_a_part_of_one_and_that_before_the_path() {
    let names = [
        "app/deep/further/a.ts",
        "docs/my-app.md",
        "src/longer/path/App.tsx",
        "src/OldApp.ts",
        "src/app.ts",
        "src/snapped.ts",
        "src/other.ts",
    ];
    assert_eq!(
        best(&names, "aPP"),
        [
            "src/app.ts",
            "src/longer/path/App.tsx",
            "src/OldApp.ts",
            "docs/my-app.md",
            "src/snapped.ts",
            "app/deep/further/a.ts",
        ]
    );
}

#[test]
fn nothing_typed_and_a_folder_with_its_slash_show_what_stands_right_there() {
    let names = [
        ".github/",
        ".github/ci.yml",
        "README.md",
        "src/",
        "src/a/",
        "src/a/b.ts",
        "src/z.ts",
        "srcs/",
    ];
    assert_eq!(best(&names, ""), ["src/", "srcs/", "README.md", ".github/"]);
    assert_eq!(best(&names, "SRC/"), ["src/a/", "src/z.ts"]);
    assert_eq!(best(&names, "src/a"), ["src/a/", "src/a/b.ts"]);
    assert_eq!(best(&names, "nowhere/"), [""; 0]);
}

#[test]
fn a_korean_name_is_found_in_either_form() {
    for stored in [NFC_NAME, NFD_NAME] {
        for typed in ["\u{d55c}", "\u{1112}\u{1161}\u{11ab}"] {
            assert_eq!(best(&[stored], typed), [stored]);
        }
    }
}

#[test]
fn what_git_ignores_and_what_keeps_secrets_is_never_listed() {
    let folder = test_folder::TestFolder::canonical("named-files");
    git(&folder, &["init", "-q"]);
    plant(
        &folder,
        &[
            ".gitignore",
            ".github/ci.yml",
            "src/app.ts",
            "my notes.md",
            NFD_NAME,
            "ignored/out.js",
            ".env",
            ".env.local",
            "src/.env.production",
            ".npmrc",
            ".ssh/config",
            "deploy/id_rsa",
            "deploy/id_ecdsa.pub",
            "keys/server.pem",
            "keys/apple.p8",
            "keys/id_dsa",
            "keys/passwords.kdbx",
            "keys/putty.ppk",
            "deploy/kubeconfig",
            "deploy/prod.tfvars",
            "deploy/service-account-prod.json",
            "deploy/terraform.tfstate",
            "deploy/terraform.tfstate.backup",
            "deploy/terraform.tfstate.1700000000.backup",
            "deploy/serviceAccountKey.json",
            "keys/id_ed25519_work",
            "keys/id_rsa_work",
            "deploy/prod.auto.tfvars.json",
            "src/service-account.ts",
            "secrets/plain.md",
        ],
    );
    fs::write(folder.join(".gitignore"), "ignored/\n").unwrap();
    // Even one that somebody gave to Git.
    git(&folder, &["add", "-f", "src/app.ts", ".env"]);
    let korean = if cfg!(target_os = "macos") {
        NFC_NAME
    } else {
        NFD_NAME
    };
    let mut expected = vec![
        ".github/",
        ".github/ci.yml",
        ".gitignore",
        "my notes.md",
        "src/",
        "src/app.ts",
        "src/service-account.ts",
        korean,
    ];
    expected.sort_unstable();
    assert_eq!(listed(&folder).unwrap(), expected);
    let below = listed(&folder.join("src")).unwrap();
    assert_eq!(
        below,
        ["app.ts", "service-account.ts"],
        "as the agent there would name it"
    );
}

#[test]
fn a_folder_without_git_is_walked_within_its_limits() {
    let folder = test_folder::TestFolder::canonical("named-files");
    plant(
        &folder,
        &["a.md", "b/c.md", "node_modules/x.js", ".hidden/y", ".env"],
    );
    assert_eq!(listed(&folder).unwrap(), ["a.md", "b/", "b/c.md"]);
    assert_eq!(walked(&folder, 0, || true), [""; 0]);
    let mut looks = 0;
    let found = walked(&folder, usize::MAX, || {
        looks += 1;
        looks < 3
    });
    assert!(found.len() < 3, "{found:?}");
}

#[test]
fn names_are_held_while_somebody_types_and_read_again_for_one_that_is_missed() {
    let folder = test_folder::TestFolder::canonical("named-files");
    git(&folder, &["init", "-q"]);
    plant(&folder, &["one.md", "gone.md"]);
    let runtime = tokio::runtime::Runtime::new().unwrap();
    let files = NamedFiles::read_on(runtime.handle());
    let begun = Instant::now();
    let named = |at, typed| files.that_fit_at(at, &folder, typed, &budget()).unwrap();
    assert_eq!(named(begun, ""), ["gone.md", "one.md"]);
    plant(&folder, &["two.md"]);
    fs::remove_file(folder.join("gone.md")).unwrap();
    assert_eq!(
        named(begun, ""),
        ["one.md"],
        "held, without the deleted one"
    );
    assert_eq!(named(begun, "two"), [""; 0], "looked for a moment ago");
    let later = begun + MISSED_AGAIN_AFTER;
    assert_eq!(named(later, "two"), ["two.md"]);
    let elsewhere = folder.join("nowhere");
    let there = files.that_fit(&elsewhere, "", &budget()).unwrap();
    assert_eq!(there, [""; 0], "of another folder");
}

/// Some 20 ms in a build that ships; this one is not optimized and may share the computer.
#[test]
fn a_hundred_thousand_names_are_ranked_within_two_seconds() {
    let names: Vec<String> = (0..100_000)
        .map(|at| format!("packages/area-{}/src/Component{at}.tsx", at % 700))
        .collect();
    for typed in ["", "c", "component4242", "packages/area-3", "nothing"] {
        let begun = Instant::now();
        let found = ranked::best(&names, typed).take(NAMES_SHOWN).count();
        let took = begun.elapsed();
        println!("{typed:?}: {found} in {took:?}");
        assert!(took < Duration::from_secs(2), "{typed:?} took {took:?}");
    }
}
