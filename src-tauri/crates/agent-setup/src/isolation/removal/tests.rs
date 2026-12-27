use super::*;
#[cfg(target_os = "macos")]
use crate::isolation::{
    keychain::{
        DELETE_ITEM, FIND_ITEM, Lookup, items_of_folder, look_up, sign_in_items,
        test_support::{Deletion, KeychainStandIn},
    },
    sign_in_mark::signed_in_here,
};
use crate::test_folder::TestFolder;
use std::path::PathBuf;

/// A keychain that never answers must not hold a test for the time a person gets.
const BRIEFLY: Duration = Duration::from_secs(3);

/// The files each agent leaves in its folder besides its chats: a login, the mark of a sign-in made
/// here, settings, an account's name and a folder of its own.
fn folder_in_use(base: &Path, runtime_id: &str) -> PathBuf {
    let spec = isolation_for(runtime_id).expect("an isolated runtime");
    let dir = spec.dir(base);
    std::fs::create_dir_all(dir.join("cache").join("inner")).expect("the folder");
    for file in [
        spec.credentials_file,
        ".atlas-signed-in-here",
        "settings.json",
        ".claude.json",
        "cache/inner/file",
    ] {
        std::fs::write(dir.join(file), b"{}").expect("a file");
    }
    dir
}

fn put_chat(dir: &Path, chat: &str) -> PathBuf {
    let chat = dir.join(chat);
    std::fs::create_dir_all(chat.parent().expect("a folder")).expect("the chat's folder");
    std::fs::write(&chat, b"what was said").expect("a chat");
    chat
}

fn names_in(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(dir)
        .expect("the folder is there")
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

/// People have chats in this folder: another name for it, or a Remove that takes them, loses them.
#[test]
fn the_chats_of_the_adapter_are_found_in_their_folder_after_a_remove() {
    let base = TestFolder::new("adapter-chats");
    let home = base.join("agent-config/claude-acp");
    let chat = put_chat(&home, "projects/-vault/chat.jsonl");
    clear_app_folder("claude-acp", &base, BRIEFLY).expect("the folder is cleared");
    assert_eq!(super::super::home_of_adapter_chats(&base), Some(home));
    assert_eq!(std::fs::read(&chat).unwrap(), b"what was said");
}

#[test]
fn an_agent_without_a_chat_was_not_used_before() {
    let base = TestFolder::new("never-chatted");
    folder_in_use(&base, "claude-acp");
    assert!(!chatted_before("claude-acp", &base));
    assert!(!chatted_before("no-such-agent", &base));
}

#[test]
fn the_mark_of_an_ended_copy_offers_nothing_to_remove() {
    let base = TestFolder::new("only-the-mark");
    let dir = folder_in_use(&base, "claude-acp");
    put_chat(&dir, "projects/-vault/chat.jsonl");
    clear_app_folder("claude-acp", &base, BRIEFLY).expect("the folder is cleared");

    std::fs::write(dir.join(NO_COPY_MARK), b"").expect("the mark of the app's start");
    assert!(!kept_for("claude-acp", &base).removable);

    std::fs::write(dir.join("settings.json"), b"{}").expect("the settings of the next chat");
    assert!(kept_for("claude-acp", &base).removable);
}

#[test]
fn only_the_past_chats_stay_in_an_agents_folder() {
    let cases: [(&str, &[&str], &[&str]); 2] = [
        ("claude-acp", &["projects/-vault/chat.jsonl"], &["projects"]),
        (
            "codex-acp",
            &[
                "sessions/2026/12/23/rollout-chat.jsonl",
                "archived_sessions/rollout-old.jsonl",
                "session_index.jsonl",
            ],
            &["archived_sessions", "session_index.jsonl", "sessions"],
        ),
    ];
    for (runtime_id, chats, left) in cases {
        let base = TestFolder::new("clear-folder");
        let dir = folder_in_use(&base, runtime_id);
        let chats: Vec<PathBuf> = chats.iter().map(|chat| put_chat(&dir, chat)).collect();

        clear_app_folder(runtime_id, &base, BRIEFLY).expect("the folder is cleared");
        assert!(chatted_before(runtime_id, &base), "{runtime_id}");

        assert_eq!(names_in(&dir), left, "{runtime_id}");
        for chat in chats {
            assert_eq!(std::fs::read(&chat).unwrap(), b"what was said");
        }
        clear_app_folder(runtime_id, &base, BRIEFLY)
            .expect("a second press finds nothing to delete");
    }
}

#[test]
fn a_folder_without_chats_goes_whole() {
    let base = TestFolder::new("clear-no-chats");
    let dir = folder_in_use(&base, "claude-acp");
    clear_app_folder("claude-acp", &base, BRIEFLY).expect("the folder is cleared");
    assert!(!dir.exists());
}

/// An earlier Atlas linked the terminal's login, and a person may have linked a folder of theirs:
/// deleting the link never deletes what it points at.
#[cfg(unix)]
#[test]
fn a_link_goes_and_what_it_points_at_stays() {
    use std::os::unix::fs::symlink;

    let base = TestFolder::new("clear-links");
    let theirs = base.join("home").join(".claude");
    std::fs::create_dir_all(&theirs).unwrap();
    std::fs::write(theirs.join(".credentials.json"), b"theirs").unwrap();
    let dir = isolation_for("claude-acp").unwrap().dir(&base);
    std::fs::create_dir_all(&dir).unwrap();
    symlink(
        theirs.join(".credentials.json"),
        dir.join(".credentials.json"),
    )
    .unwrap();
    symlink(&theirs, dir.join("skills")).unwrap();

    clear_app_folder("claude-acp", &base, BRIEFLY).expect("the links are deleted");
    assert!(!dir.exists());
    assert_eq!(names_in(&theirs), [".credentials.json"]);

    // The whole folder linked to theirs.
    symlink(&theirs, &dir).unwrap();
    clear_app_folder("claude-acp", &base, BRIEFLY).expect("the link is deleted");
    assert!(!dir.is_symlink());
    assert_eq!(names_in(&theirs), [".credentials.json"]);
}

/// A deletion that failed, never ended, only said it worked, or a keychain that does not answer:
/// each is a failure, and every file, the mark included, is where it was.
#[cfg(target_os = "macos")]
#[test]
fn a_sign_in_that_may_still_be_stored_stops_the_removal_before_anything_else() {
    let refused = |base: &Path, keychain: fn(&str) -> KeychainStandIn| {
        let dir = folder_in_use(base, "claude-acp");
        put_chat(&dir, "projects/-vault/chat.jsonl");
        let before = names_in(&dir);
        let _keychain = keychain(&sign_in_items(&dir)[0]);

        let kept =
            clear_app_folder("claude-acp", base, BRIEFLY).expect_err("the sign-in is still stored");

        assert_eq!(names_in(&dir), before, "something was deleted");
        assert!(signed_in_here(&dir));
        kept
    };
    for keychain in [
        (|service| KeychainStandIn::holding(service, 1, Deletion::Fails))
            as fn(&str) -> KeychainStandIn,
        |service| KeychainStandIn::holding(service, 1, Deletion::NeverEnds),
        |service| KeychainStandIn::holding(service, 1, Deletion::LiesThatItWorked),
    ] {
        let base = TestFolder::new("clear-kept");
        assert!(matches!(
            refused(&base, keychain),
            NotRemoved::KeychainRefused
        ));
    }
    let base = TestFolder::new("clear-locked");
    assert!(matches!(
        refused(&base, |_| KeychainStandIn::locked()),
        NotRemoved::KeychainUnanswered
    ));
}

/// The folder's sign-in and the API key a Console sign-in left are items of its own, and one service
/// can hold an item per account. The sign-in is gone only when all of them are, and then its mark goes.
#[cfg(target_os = "macos")]
#[test]
fn every_item_of_the_folder_goes_before_its_mark() {
    let base = TestFolder::new("clear-items");
    let dir = isolation_for("claude-acp").expect("the folder").dir(&base);
    let of_the_folder = items_of_folder(&dir);
    assert_eq!(of_the_folder.len(), 2, "the sign-in and the API key");
    for service in &of_the_folder {
        folder_in_use(&base, "claude-acp");
        let keychain = KeychainStandIn::holding(service, 2, Deletion::Works);

        remove_app_login("claude-acp", &dir, BRIEFLY).expect("the sign-in is gone");

        assert_eq!(
            look_up(service),
            Lookup::Absent,
            "{service} is still stored"
        );
        for call in keychain.calls() {
            assert!([FIND_ITEM, DELETE_ITEM].contains(&call[0].as_str()));
            assert!(
                of_the_folder.contains(&call[2]),
                "not the folder's: {call:?}"
            );
        }
        assert!(!signed_in_here(&dir));
        assert!(!dir.join(".credentials.json").exists());
        assert!(dir.join("settings.json").exists());
    }
    folder_in_use(&base, "claude-acp");
    let _keychain = KeychainStandIn::holding(&of_the_folder[1], 1, Deletion::Fails);
    remove_app_login("claude-acp", &dir, BRIEFLY).expect_err("the key is still stored");
    assert!(signed_in_here(&dir), "the mark went before the last item");
}

/// Deleting a missing item can raise a macOS approval dialog, so it is only looked for.
#[cfg(target_os = "macos")]
#[test]
fn a_missing_item_is_never_deleted_and_codex_has_none_to_look_for() {
    let base = TestFolder::new("clear-none");
    let dir = folder_in_use(&base, "claude-acp");
    folder_in_use(&base, "codex-acp");
    let keychain = KeychainStandIn::install(&[]);
    clear_app_folder("codex-acp", &base, BRIEFLY).expect("cleared");
    assert!(keychain.calls().is_empty());
    clear_app_folder("claude-acp", &base, BRIEFLY).expect("cleared");
    let looked_for: Vec<Vec<String>> = items_of_folder(&dir)
        .into_iter()
        .map(|item| vec![FIND_ITEM.into(), "-s".into(), item])
        .collect();
    assert_eq!(keychain.calls(), looked_for);
}

/// macOS may ask for the password first. A press waits while the person types it.
#[cfg(target_os = "macos")]
#[test]
fn a_deletion_waits_for_a_password_longer_than_a_lookup_does() {
    let base = TestFolder::new("clear-password");
    let dir = folder_in_use(&base, "claude-acp");
    let service = &sign_in_items(&dir)[0];
    let _keychain = KeychainStandIn::holding(service, 1, Deletion::WorksAfterAPassword);
    clear_app_folder("claude-acp", &base, PASSWORD_DIALOG_TIME).expect("the sign-in is gone");
    assert!(!dir.exists());
}
