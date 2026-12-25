use super::super::keychain::{
    DELETE_ITEM, FIND_ITEM,
    test_support::{Deletion, KeychainStandIn},
};
use super::super::{ClaudeFolder, CurrentLogin, prepare_for_sign_in, prepare_runtime_isolation};
use super::*;
use crate::test_folder::TestFolder;

/// Atlas's data folder as a version that copied the sign-in left it: settings, no mark.
fn prepared_before() -> (TestFolder, PathBuf) {
    let app_data = TestFolder::new("copied-sign-in");
    let dir = super::super::isolation_for("claude-acp")
        .expect("the folder")
        .dir(&app_data);
    std::fs::create_dir_all(&dir).expect("the folder");
    std::fs::write(dir.join("settings.json"), "{}").expect("the folder");
    (app_data, dir)
}

fn holding(dir: &Path, deletion: Deletion) -> KeychainStandIn {
    KeychainStandIn::holding(&item_of_folder(dir), 1, deletion)
}

fn start(app_data: &Path) -> Result<PathBuf, String> {
    prepare_runtime_isolation("claude-acp", app_data, None).map(|(_, dir)| dir)
}

fn deletions(keychain: &KeychainStandIn) -> usize {
    let calls = keychain.calls();
    calls
        .iter()
        .filter(|call| call.first().is_some_and(|verb| verb == DELETE_ITEM))
        .count()
}

/// The first start after the update deletes the copy, by Atlas's own item name alone, without reading
/// a secret; an item found there later is the person's own sign-in and stays.
#[test]
fn the_copy_goes_once_and_no_other_item_is_touched() {
    let (app_data, dir) = prepared_before();
    {
        let keychain = holding(&dir, Deletion::Works);
        assert_eq!(held_in(&dir), Held::Copy);
        start(&app_data).expect("a start");
        assert_eq!(held_in(&dir), Held::Nothing);
        let service = item_of_folder(&dir);
        for call in keychain.calls() {
            assert!([FIND_ITEM, DELETE_ITEM].contains(&call[0].as_str()));
            assert_eq!(call[1..], ["-s", &service], "another item, or a secret");
        }
        assert_eq!(deletions(&keychain), 1);
    }
    let keychain = holding(&dir, Deletion::Works);
    assert_eq!(held_in(&dir), Held::Own);
    start(&app_data).expect("a later start");
    end_copy_at_start(&app_data);
    prepare_for_sign_in("claude-acp", &app_data).expect("a later sign-in");
    assert_eq!(deletions(&keychain), 0);
}

/// The mark says the person signed in from Atlas. A folder without Atlas's settings, or one that is a
/// link, does not say who made the item. In every doubt it stays, now and at each later start.
#[test]
fn an_item_that_may_be_the_persons_stays() {
    let marked = |dir: &Path| std::fs::write(dir.join(".atlas-signed-in-here"), b"").unwrap();
    let bare = |dir: &Path| std::fs::remove_file(dir.join("settings.json")).unwrap();
    let linked = |dir: &Path| {
        let elsewhere = dir.with_file_name("elsewhere");
        std::fs::rename(dir, &elsewhere).unwrap();
        std::os::unix::fs::symlink(&elsewhere, dir).unwrap();
    };
    for (what, change) in [
        ("signed in from Atlas", &marked as &dyn Fn(&Path)),
        ("no settings of Atlas", &bare),
        ("a linked folder", &linked),
    ] {
        let (app_data, dir) = prepared_before();
        change(&dir);
        let keychain = holding(&dir, Deletion::Works);
        end_copy_at_start(&app_data);
        for _ in 0..2 {
            start(&app_data).expect("a start");
        }
        assert_eq!(held_in(&dir), Held::Own, "{what}");
        assert_eq!(deletions(&keychain), 0, "{what}");
    }
}

/// A copy the keychain keeps, or says nothing about, is not used: the start asks for a sign-in, no
/// sign-in begins over the copy, and the next start tries again.
#[test]
fn nothing_starts_or_signs_in_over_a_copy_that_is_still_there() {
    let (app_data, dir) = prepared_before();
    for keychain in [holding as fn(&Path, Deletion) -> KeychainStandIn, |_, _| {
        KeychainStandIn::locked()
    }] {
        let _keychain = keychain(&dir, Deletion::Fails);
        let refused = start(&app_data).unwrap_err();
        assert!(
            refused.starts_with("isolation-failed:sign-in-needed:"),
            "{refused}"
        );
        assert!(prepare_for_sign_in("claude-acp", &app_data).is_err());
    }
    let keychain = holding(&dir, Deletion::Works);
    start(&app_data).expect("the next start");
    assert_eq!(deletions(&keychain), 1);
}

/// A newer Atlas may keep more in the file that says no copy is left; this one leaves its bytes.
#[test]
fn a_newer_no_copy_mark_is_kept_as_it_is() {
    const NEWER_MARK: &[u8] =
        include_bytes!("../../../../tests/fixtures/format-plus-one/atlas-copies-no-sign-in");
    let (app_data, dir) = prepared_before();
    std::fs::write(dir.join(NO_COPY_MARK), NEWER_MARK).unwrap();
    let keychain = holding(&dir, Deletion::Works);
    start(&app_data).expect("a start");
    assert_eq!(std::fs::read(dir.join(NO_COPY_MARK)).unwrap(), NEWER_MARK);
    assert_eq!(deletions(&keychain), 0);
}

/// An organization's managed settings sign the whole computer in, Bedrock and the other platforms
/// included. Such a person keeps chatting: the old copy goes and no sign-in is asked for.
#[test]
fn a_computer_its_organization_signs_in_needs_no_card() {
    let (app_data, dir) = prepared_before();
    let _keychain = holding(&dir, Deletion::Works);
    let cli = app_data.join("claude");
    crate::test_program::write_stand_in(&cli, "exit 0");
    let folder = ClaudeFolder {
        cli: &cli,
        app_data_dir: &app_data,
        path_env: "/bin",
    };
    assert_eq!(folder.current_login(), Some(CurrentLogin::Computer));
    start(&app_data).expect("a start");
    assert_eq!(folder.current_login(), Some(CurrentLogin::Computer));
}

/// A person who opens no chat keeps no copy either, and a computer Atlas never set up is not asked.
#[test]
fn the_apps_start_ends_the_copy_too() {
    let (app_data, dir) = prepared_before();
    let keychain = holding(&dir, Deletion::Works);
    end_copy_at_start(&app_data);
    assert_eq!(deletions(&keychain), 1);
    drop(keychain);

    let fresh = TestFolder::new("copied-none");
    let keychain = KeychainStandIn::install(&[]);
    end_copy_at_start(&fresh);
    start(&fresh).expect("a first start");
    assert!(keychain.calls().is_empty());
}

/// A screen that opens before the copy is gone reads "signed out": `claude` is not asked, since it
/// could renew the copy and end the terminal's sign-in with it.
#[test]
fn claude_is_never_asked_about_a_copy() {
    let (app_data, dir) = prepared_before();
    let _keychain = holding(&dir, Deletion::Works);
    let (cli, asked) = (app_data.join("claude"), app_data.join("asked"));
    crate::test_program::write_stand_in(
        &cli,
        &format!(
            "echo \"$CLAUDE_CONFIG_DIR\" >> '{}'; exit 1",
            asked.display()
        ),
    );
    let folder = ClaudeFolder {
        cli: &cli,
        app_data_dir: &app_data,
        path_env: "/bin",
    };
    assert_eq!(folder.current_login(), Some(CurrentLogin::SignedOut));
    let folders = std::fs::read_to_string(&asked).expect("the whole computer was asked about");
    assert!(!folders.contains("agent-config"), "{folders}");
}
