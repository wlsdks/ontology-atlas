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
    KeychainStandIn::holding(
        sign_in_items(dir).first().expect("a folder has a name"),
        1,
        deletion,
    )
}

fn start(app_data: &Path) -> Result<PathBuf, String> {
    prepare_runtime_isolation("claude-acp", app_data, None).map(|(_, dir)| dir)
}

fn may_start(app_data: &Path) -> Result<(), String> {
    ClaudeFolder {
        cli: Path::new("/usr/bin/true"),
        app_data_dir: app_data,
        path_env: "/bin",
    }
    .may_start()
}

fn deletions(keychain: &KeychainStandIn) -> usize {
    let calls = keychain.calls();
    calls
        .iter()
        .filter(|call| call.first().is_some_and(|verb| verb == DELETE_ITEM))
        .count()
}

/// The first start after the update deletes the copy, by Atlas's own item name alone, without reading
/// a secret. One found there later may be the person's or a copy an older Atlas brought back: it
/// stays, and no conversation starts on it.
#[test]
fn the_copy_goes_once_and_no_other_item_is_touched() {
    let (app_data, dir) = prepared_before();
    {
        let keychain = holding(&dir, Deletion::Works);
        assert_eq!(held_in(&dir), Held::Unmarked);
        start(&app_data).expect("a start");
        assert_eq!(held_in(&dir), Held::Nothing);
        let service = &sign_in_items(&dir)[0];
        for call in keychain.calls() {
            assert!([FIND_ITEM, DELETE_ITEM].contains(&call[0].as_str()));
            assert_eq!(call[1..], ["-s", service], "another item, or a secret");
        }
        assert_eq!(deletions(&keychain), 1);
    }
    let keychain = holding(&dir, Deletion::Works);
    assert_eq!(held_in(&dir), Held::Unmarked);
    assert!(may_start(&app_data).is_err());
    start(&app_data).expect("a later start");
    end_copy_at_start(&app_data);
    assert_eq!(deletions(&keychain), 0);
}

/// `claude` may sign an old sign-in out before it stores the new one, and this one may be the
/// terminal's, brought back by an older Atlas. The press deletes the one item of Atlas's own folder.
#[test]
fn a_press_deletes_an_unmarked_sign_in_first_and_nothing_else() {
    let (app_data, dir) = prepared_before();
    std::fs::write(dir.join(NO_COPY_MARK), b"").unwrap();
    let keychain = holding(&dir, Deletion::Works);
    prepare_for_sign_in("claude-acp", &app_data).expect("the sign-in may begin");
    assert_eq!(held_in(&dir), Held::Nothing);
    assert_eq!(deletions(&keychain), 1);
    for call in keychain.calls() {
        assert!([FIND_ITEM, DELETE_ITEM].contains(&call[0].as_str()));
        assert_eq!(call[1..], ["-s", &sign_in_items(&dir)[0]], "{call:?}");
    }
}

/// A person who signs in with another account keeps the one they made until `claude` replaces it.
#[test]
fn a_press_leaves_a_sign_in_made_in_atlas() {
    let (app_data, dir) = prepared_before();
    std::fs::write(dir.join(".atlas-signed-in-here"), b"").unwrap();
    let keychain = holding(&dir, Deletion::Works);
    prepare_for_sign_in("claude-acp", &app_data).expect("the sign-in may begin");
    assert_eq!(deletions(&keychain), 0);
}

/// The mark says the person signed in from Atlas. A folder without Atlas's settings, or one that is a
/// link, does not say who made the item. In every doubt it stays, now and at each later start, and only a
/// marked one is used.
#[test]
fn an_item_that_may_be_the_persons_stays() {
    let marked = |dir: &Path| std::fs::write(dir.join(".atlas-signed-in-here"), b"").unwrap();
    let bare = |dir: &Path| std::fs::remove_file(dir.join("settings.json")).unwrap();
    let linked = |dir: &Path| {
        let elsewhere = dir.with_file_name("elsewhere");
        std::fs::rename(dir, &elsewhere).unwrap();
        std::os::unix::fs::symlink(&elsewhere, dir).unwrap();
    };
    for (held, what, change) in [
        (Held::Own, "signed in", &marked as &dyn Fn(&Path)),
        (Held::Unmarked, "no settings of Atlas", &bare),
        (Held::Unmarked, "a linked folder", &linked),
    ] {
        let (app_data, dir) = prepared_before();
        change(&dir);
        let keychain = holding(&dir, Deletion::Works);
        end_copy_at_start(&app_data);
        for _ in 0..2 {
            start(&app_data).expect("a start");
        }
        assert_eq!(held_in(&dir), held, "{what}");
        assert_eq!(may_start(&app_data).is_ok(), held == Held::Own, "{what}");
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
        include_bytes!("../../../../../../tests/fixtures/format-plus-one/atlas-copies-no-sign-in");
    let (app_data, dir) = prepared_before();
    std::fs::write(dir.join(NO_COPY_MARK), NEWER_MARK).unwrap();
    let keychain = holding(&dir, Deletion::Works);
    start(&app_data).expect("a start");
    assert_eq!(std::fs::read(dir.join(NO_COPY_MARK)).unwrap(), NEWER_MARK);
    assert_eq!(deletions(&keychain), 0);
}

/// An organization's managed settings sign the whole computer in, Bedrock and the other platforms
/// included. Such a person keeps chatting: the old copy goes and no sign-in is asked for. Until it is
/// gone both answers are "sign in", since no conversation starts over it, whatever the computer holds.
#[test]
fn a_computer_its_organization_signs_in_needs_no_card() {
    let (app_data, dir) = prepared_before();
    let _keychain = holding(&dir, Deletion::Works);
    let cli = app_data.join("claude");
    test_git_settings::write_stand_in(&cli, "exit 0");
    let folder = ClaudeFolder {
        cli: &cli,
        app_data_dir: &app_data,
        path_env: "/bin",
    };
    assert_eq!(folder.current_login(), Some(CurrentLogin::SignedOut));
    assert!(folder.may_start().is_err());
    start(&app_data).expect("a start");
    assert_eq!(folder.current_login(), Some(CurrentLogin::Computer));
    assert_eq!(folder.may_start(), Ok(()));
}

/// One that an older Atlas brought back stays at a start. Agents and the start then say the same, and
/// the press of a sign-in clears it, also when the person stops there.
#[test]
fn an_unmarked_sign_in_beside_the_computers_own_asks_for_a_press_and_the_press_clears_it() {
    let (app_data, dir) = prepared_before();
    std::fs::write(dir.join(NO_COPY_MARK), b"").unwrap();
    let _keychain = holding(&dir, Deletion::Works);
    let cli = app_data.join("claude");
    test_git_settings::write_stand_in(&cli, "exit 0");
    let folder = ClaudeFolder {
        cli: &cli,
        app_data_dir: &app_data,
        path_env: "/bin",
    };
    start(&app_data).expect("a start");
    assert_eq!(folder.chats_are_signed_in(), Some(false));
    assert!(folder.may_start().is_err());
    prepare_for_sign_in("claude-acp", &app_data).expect("the sign-in may begin");
    assert_eq!(folder.current_login(), Some(CurrentLogin::Computer));
    assert_eq!(folder.may_start(), Ok(()));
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
    test_git_settings::write_stand_in(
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
    assert!(!asked.exists(), "claude was asked, and cannot change it");
}
