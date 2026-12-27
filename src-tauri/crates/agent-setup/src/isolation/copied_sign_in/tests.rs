use super::super::keychain::{
    DELETE_ITEM, FIND_ITEM,
    test_support::{Deletion, KeychainStandIn},
};
use super::super::{clear_app_folder, isolation_for};
use super::*;
use crate::test_folder::TestFolder;

/// Atlas's data folder as a version that copied the sign-in left it: settings, no mark, and a chat.
fn prepared_before() -> (TestFolder, PathBuf) {
    let app_data = TestFolder::new("copied-sign-in");
    let dir = isolation_for("claude-acp")
        .expect("the folder")
        .dir(&app_data);
    std::fs::create_dir_all(dir.join("projects/-vault")).expect("the folder");
    std::fs::write(dir.join("settings.json"), "{}").expect("the settings");
    std::fs::write(chat_in(&dir), "what was said").expect("the chat");
    (app_data, dir)
}

fn chat_in(dir: &Path) -> PathBuf {
    dir.join("projects/-vault/chat.jsonl")
}

fn holding(dir: &Path, deletion: Deletion) -> KeychainStandIn {
    KeychainStandIn::holding(
        sign_in_items(dir).first().expect("a folder has a name"),
        1,
        deletion,
    )
}

fn deletions(keychain: &KeychainStandIn) -> usize {
    let calls = keychain.calls();
    calls
        .iter()
        .filter(|call| call.first().is_some_and(|verb| verb == DELETE_ITEM))
        .count()
}

/// The first start after the update deletes the copy, by Atlas's own item name alone, without reading
/// a secret, and the chats stay. One found there later may be the person's or a copy an older Atlas
/// brought back: a start leaves it, and Remove takes it.
#[test]
fn the_copy_goes_once_the_chats_stay_and_no_other_item_is_touched() {
    let (app_data, dir) = prepared_before();
    {
        let keychain = holding(&dir, Deletion::Works);
        assert_eq!(kept_in(&dir), KeptSignIn::App);
        end_copy_at_start(&app_data);
        assert_eq!(kept_in(&dir), KeptSignIn::None);
        let service = &sign_in_items(&dir)[0];
        for call in keychain.calls() {
            assert!([FIND_ITEM, DELETE_ITEM].contains(&call[0].as_str()));
            assert_eq!(call[1..], ["-s", service], "another item, or a secret");
        }
        assert_eq!(deletions(&keychain), 1);
        assert_eq!(std::fs::read(chat_in(&dir)).unwrap(), b"what was said");
    }
    let keychain = holding(&dir, Deletion::Works);
    end_copy_at_start(&app_data);
    assert_eq!(deletions(&keychain), 0);
    assert_eq!(kept_in(&dir), KeptSignIn::App);
    clear_app_folder("claude-acp", &app_data, Duration::from_secs(3)).expect("the press");
    assert_eq!(kept_in(&dir), KeptSignIn::None);
    assert_eq!(std::fs::read(chat_in(&dir)).unwrap(), b"what was said");
}

/// The mark says the person signed in from Atlas. A folder without Atlas's settings, or one that is a
/// link, does not say who made the item. In every doubt it stays at each start.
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
        ("signed in", &marked as &dyn Fn(&Path)),
        ("no settings of Atlas", &bare),
        ("a linked folder", &linked),
    ] {
        let (app_data, dir) = prepared_before();
        change(&dir);
        let keychain = holding(&dir, Deletion::Works);
        for _ in 0..2 {
            end_copy_at_start(&app_data);
        }
        assert_eq!(kept_in(&dir), KeptSignIn::App, "{what}");
        assert_eq!(deletions(&keychain), 0, "{what}");
    }
}

/// A copy the keychain keeps, or says nothing about, is tried again at the next start.
#[test]
fn a_copy_that_did_not_go_is_tried_again() {
    let (app_data, dir) = prepared_before();
    for keychain in [holding as fn(&Path, Deletion) -> KeychainStandIn, |_, _| {
        KeychainStandIn::locked()
    }] {
        let _keychain = keychain(&dir, Deletion::Fails);
        end_copy_at_start(&app_data);
        assert!(!dir.join(NO_COPY_MARK).exists());
    }
    let keychain = holding(&dir, Deletion::Works);
    end_copy_at_start(&app_data);
    assert_eq!(deletions(&keychain), 1);
}

/// A newer Atlas may keep more in the file that says no copy is left; this one leaves its bytes.
#[test]
fn a_newer_no_copy_mark_is_kept_as_it_is() {
    const NEWER_MARK: &[u8] =
        include_bytes!("../../../../../tests/fixtures/format-plus-one/atlas-copies-no-sign-in");
    let (app_data, dir) = prepared_before();
    std::fs::write(dir.join(NO_COPY_MARK), NEWER_MARK).unwrap();
    let keychain = holding(&dir, Deletion::Works);
    end_copy_at_start(&app_data);
    assert_eq!(std::fs::read(dir.join(NO_COPY_MARK)).unwrap(), NEWER_MARK);
    assert_eq!(deletions(&keychain), 0);
}

#[test]
fn a_computer_atlas_never_set_up_is_not_asked() {
    let fresh = TestFolder::new("copied-none");
    let keychain = KeychainStandIn::install(&[]);
    end_copy_at_start(&fresh);
    assert!(keychain.calls().is_empty());
}
