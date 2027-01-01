use std::path::{Path, PathBuf};

use tauri::async_runtime::block_on;
use work_tickets::{AskedIs, ConceptUid, Found, NewTicket, Plan, Scope, TicketStore, WrittenBy};

use super::protocol::{DisplayName, KeyUpdate, KeyValue, NewNodeRequest};
use super::*;

const UID_A: &str = "0f1e2d3c-4b5a-4678-9abc-def012345678";
const UID_B: &str = "1f1e2d3c-4b5a-4678-9abc-def012345678";

struct Folder {
    _temp: tempfile::TempDir,
    root: PathBuf,
}

impl Folder {
    fn with(files: &[(&str, &str)]) -> Self {
        let temp = tempfile::tempdir().expect("a folder");
        let root = confined_files::verbatim::canonicalize(temp.path()).expect("a real path");
        for (name, text) in files {
            let path = root.join(name);
            std::fs::create_dir_all(path.parent().expect("a parent")).expect("folders");
            std::fs::write(path, text).expect("a file");
        }
        Self { _temp: temp, root }
    }

    fn path(&self) -> String {
        self.root.to_string_lossy().to_string()
    }

    fn text(&self, name: &str) -> String {
        std::fs::read_to_string(self.root.join(name)).expect("the file")
    }

    fn has(&self, name: &str) -> bool {
        Path::new(&self.root.join(name)).exists()
    }

    fn modified_ms(&self, name: &str) -> f64 {
        let modified = std::fs::metadata(self.root.join(name))
            .and_then(|metadata| metadata.modified())
            .expect("a time");
        confined_files::ModifiedTime::from_nanoseconds(
            i128::from(confined_files::epoch_milliseconds(modified)) * 1_000_000,
        )
        .milliseconds()
    }

    /// The version of the note on the disk, as a person who just opened it saw it.
    fn seen(&self, slug: &str) -> EditOf {
        EditOf::SeenAt(self.modified_ms(&format!("{slug}.md")))
    }
}

fn text(key: &str, value: &str) -> KeyUpdate {
    KeyUpdate {
        key: key.into(),
        value: KeyValue::Text(value.into()),
    }
}

fn node(title: &str, kind: &str) -> String {
    format!("---\nuid: {UID_A}\nslug: {kind}s/{title}\nkind: {kind}\ntitle: {title}\n---\n\nBody\n")
}

#[test]
fn a_patch_writes_the_editor_s_bytes_and_names_the_note_written() {
    let folder = Folder::with(&[("elements/a.md", &node("a", "element"))]);
    let reply = block_on(save_frontmatter(
        &HeldFolders::default(),
        folder.path(),
        "elements/a".into(),
        vec![
            text("title", "A one"),
            KeyUpdate {
                key: "status".into(),
                value: KeyValue::Removed(()),
            },
        ],
        EditOf::SeenAt(folder.modified_ms("elements/a.md")),
        None,
        None,
        None,
    ))
    .expect("saves");
    assert_eq!(reply.written, ["elements/a"]);
    assert_eq!(
        reply.text.as_deref(),
        Some(folder.text("elements/a.md").as_str()),
        "an Undo is checked against the text this save wrote"
    );
    assert_eq!(
        folder.text("elements/a.md"),
        format!("---\nuid: {UID_A}\nslug: elements/a\nkind: element\ntitle: A one\n---\n\nBody\n")
    );
    let unchanged = block_on(save_frontmatter(
        &HeldFolders::default(),
        folder.path(),
        "elements/a".into(),
        vec![text("title", "A one")],
        folder.seen("elements/a"),
        None,
        None,
        None,
    ))
    .expect("answers");
    assert!(unchanged.written.is_empty());
    assert_eq!(unchanged.text, None);
}

/// The open folder's rows follow an editor save before the save answers, so a window never shows
/// the version the save replaced.
#[test]
fn a_save_sends_the_note_s_new_row_to_the_open_folder_before_it_answers() {
    use std::sync::Arc;
    use std::sync::mpsc::channel;
    use std::time::Duration;

    use open_folder::{Cancellation, FolderEvent, FolderMessage};

    let folder = Folder::with(&[("elements/a.md", &node("a", "element"))]);
    let folders = HeldFolders::default();
    let (sender, inbox) = channel::<FolderMessage>();
    folders
        .start(
            "main",
            granted_vault::GrantedVault::at(&folder.root)
                .open()
                .expect("a vault"),
            1,
            Arc::new(Cancellation::default()),
            Box::new(move |message: FolderMessage| {
                let _ = sender.send(message);
            }),
        )
        .expect("held");
    while !matches!(
        inbox
            .recv_timeout(Duration::from_secs(20))
            .expect("the open")
            .event,
        FolderEvent::Ready
    ) {}

    block_on(save_frontmatter(
        &folders,
        folder.path(),
        "elements/a".into(),
        vec![text("title", "A one")],
        folder.seen("elements/a"),
        None,
        None,
        None,
    ))
    .expect("saves");

    let changed = inbox
        .try_recv()
        .expect("the new row was sent before the save answered");
    assert!(
        matches!(changed.event, FolderEvent::Changed(_)),
        "{changed:?}"
    );
    assert_eq!(changed.revision, 2);
    let rows = serde_json::to_string(&changed).expect("a message");
    assert!(
        rows.contains("\"A one\""),
        "the row carries the saved title: {rows}"
    );
}

#[test]
fn a_note_reserved_for_a_person_saves_from_the_editor() {
    let reserved = format!(
        "---\nuid: {UID_A}\nkind: element\ntitle: Held\nreview_state: human_decides\n---\n\nOld\n"
    );
    let folder = Folder::with(&[("elements/held.md", &reserved)]);
    block_on(save_frontmatter(
        &HeldFolders::default(),
        folder.path(),
        "elements/held".into(),
        vec![text("title", "Decided")],
        folder.seen("elements/held"),
        None,
        None,
        None,
    ))
    .expect("a person saves a reserved note");
    block_on(save_body(
        &HeldFolders::default(),
        folder.path(),
        "elements/held".into(),
        "New\n".into(),
        folder.text(&format!("{}.md", "elements/held")),
    ))
    .expect("and its body");
    assert_eq!(
        folder.text("elements/held.md"),
        format!(
            "---\nuid: {UID_A}\nkind: element\ntitle: Decided\nreview_state: human_decides\n---\n\nNew\n"
        )
    );
}

#[test]
fn a_note_changed_since_it_was_seen_is_refused_and_left_as_it_is() {
    let folder = Folder::with(&[("elements/a.md", &node("a", "element"))]);
    let refused = block_on(save_frontmatter(
        &HeldFolders::default(),
        folder.path(),
        "elements/a".into(),
        vec![text("title", "B")],
        EditOf::SeenAt(folder.modified_ms("elements/a.md") - 5_000.0),
        None,
        None,
        None,
    ))
    .expect_err("an older version");
    assert!(refused.starts_with("Vault conflict"), "{refused}");
    let refused = block_on(save_body(
        &HeldFolders::default(),
        folder.path(),
        "elements/a".into(),
        "x".into(),
        "another text".into(),
    ))
    .expect_err("another text");
    assert!(refused.starts_with("Vault conflict"), "{refused}");
    assert_eq!(folder.text("elements/a.md"), node("a", "element"));
}

#[test]
fn an_identity_change_is_refused_by_its_code() {
    let folder = Folder::with(&[
        ("elements/a.md", &node("a", "element")),
        (
            "elements/b.md",
            &format!("---\nuid: {UID_B}\nkind: element\n---\n"),
        ),
        ("elements/bare.md", "---\nkind: element\n---\n"),
    ]);
    let changed = block_on(save_frontmatter(
        &HeldFolders::default(),
        folder.path(),
        "elements/a".into(),
        vec![text("uid", UID_B)],
        folder.seen("elements/a"),
        None,
        None,
        None,
    ))
    .expect_err("a uid is immutable");
    assert!(changed.starts_with("identity-uid: "), "{changed}");
    let merged = block_on(save_frontmatter(
        &HeldFolders::default(),
        folder.path(),
        "elements/a".into(),
        vec![KeyUpdate {
            key: "merged_uids".into(),
            value: KeyValue::Texts(vec![UID_B.into()]),
        }],
        folder.seen("elements/a"),
        None,
        None,
        None,
    ))
    .expect_err("merge history belongs to a merge");
    assert!(merged.starts_with("identity-history: "), "{merged}");
    let collision = block_on(save_frontmatter(
        &HeldFolders::default(),
        folder.path(),
        "elements/bare".into(),
        vec![text("uid", UID_B)],
        folder.seen("elements/bare"),
        None,
        None,
        None,
    ))
    .expect_err("another note holds it");
    assert!(collision.contains("UID collision"), "{collision}");
}

/// The uid line a save gave `text`, with `text` as it was without it.
fn given(text: &str) -> (String, String) {
    let line = text
        .lines()
        .find(|line| line.starts_with("uid: "))
        .expect("a uid line");
    let uid = line.trim_start_matches("uid: ").to_string();
    (uid, text.replacen(&format!("{line}\n"), "", 1))
}

#[test]
fn a_save_from_a_text_field_changes_only_the_line_that_was_edited() {
    const HELD: &str = "\u{FEFF}---\r\ntitle: Refunds\r\n---\r\n\r\nOne\r\nTwo\r\n";
    let folder = Folder::with(&[("wiki/refunds.md", HELD)]);
    // What the page's reader and its text field hand back.
    let read = HELD.trim_start_matches('\u{FEFF}');
    let typed = read.replace("\r\n", "\n").replace("Two", "Two!");
    let saved = block_on(vault_edit_check_text(
        folder.path(),
        "wiki/refunds".into(),
        typed,
        Some(HELD.into()),
        None,
    ));
    assert_eq!(saved.unwrap(), HELD.replace("Two", "Two!"));
    block_on(save_body(
        &HeldFolders::default(),
        folder.path(),
        "wiki/refunds".into(),
        "One\nTwo?\n".into(),
        read.into(),
    ))
    .expect("a body edit of the text the page read");
    assert_eq!(folder.text("wiki/refunds.md"), HELD.replace("Two", "Two?"));
}

#[test]
fn words_kept_over_a_renamed_concept_are_saved_as_a_concept_of_their_own() {
    let renamed = node("a", "element");
    let folder = Folder::with(&[("elements/renamed.md", &renamed)]);
    let mine = renamed.replace("Body", "Mine");
    let save = |slug: &str, as_own_note: bool| {
        block_on(vault_edit_check_text(
            folder.path(),
            slug.into(),
            mine.clone(),
            None,
            Some(as_own_note),
        ))
    };
    save("elements/a", false).expect_err("the renamed concept holds the uid");
    let own = save("elements/a", true).expect("a second concept");
    let (uid, without) = given(&own);
    assert!(vault_document::schema::is_node_uid(&uid), "{uid}");
    assert_ne!(uid, UID_A);
    assert_eq!(without, given(&mine).1);
    // Nothing else holds it, so it is the same concept again.
    std::fs::remove_file(folder.root.join("elements/renamed.md")).expect("removed");
    assert_eq!(save("elements/a", true).as_deref(), Ok(mine.as_str()));
}

#[test]
fn a_note_written_by_hand_saves_from_every_door_with_a_uid_of_its_own() {
    const BARE: &str = "---\nkind: element\ntitle: Bare\nslug: elements/bare\n---\n\nWords\n";
    let folder = Folder::with(&[
        ("elements/a.md", &node("a", "element")),
        ("elements/bare.md", BARE),
        ("elements/plain.md", BARE),
    ]);
    let check = |text: &str, before: Option<&str>| {
        block_on(vault_edit_check_text(
            folder.path(),
            "elements/bare".into(),
            text.into(),
            before.map(Into::into),
            None,
        ))
    };
    let mine = BARE.replace("Words", "More words");
    let (uid, without) = given(&check(&mine, Some(BARE)).expect("a whole text"));
    assert!(vault_document::schema::is_node_uid(&uid), "{uid}");
    assert_eq!(without, mine);
    block_on(save_body(
        &HeldFolders::default(),
        folder.path(),
        "elements/plain".into(),
        "New words\n".into(),
        BARE.into(),
    ))
    .expect("a body edit");
    let (_, without) = given(&folder.text("elements/plain.md"));
    assert_eq!(without, BARE.replace("Words", "New words"));
    let taken = mine.replace("kind:", &format!("uid: {UID_A}\nkind:"));
    let refused = check(&taken, Some(BARE)).expect_err("another note holds it");
    assert!(refused.contains("UID collision"), "{refused}");

    block_on(save_frontmatter(
        &HeldFolders::default(),
        folder.path(),
        "elements/bare".into(),
        vec![text("title", "Named")],
        folder.seen("elements/bare"),
        None,
        None,
        None,
    ))
    .expect("a key edit");
    let (kept, without) = given(&folder.text("elements/bare.md"));
    assert_eq!(without, BARE.replace("title: Bare", "title: Named"));
    let (again, _) =
        given(&check(&mine, Some(&folder.text("elements/bare.md"))).expect("an older draft"));
    assert_eq!(
        again, kept,
        "a draft from before the line keeps the note's uid"
    );
}

#[test]
fn a_new_note_is_made_at_the_editor_s_address_and_never_over_another() {
    let folder = Folder::with(&[("capabilities/pay-by-card.md", "taken\n")]);
    let request = |title: &str| NewNodeRequest {
        kind: "capability".into(),
        title: title.into(),
        domain: Some("Billing".into()),
        display_names: vec![DisplayName {
            locale: "ko".into(),
            name: "결제".into(),
        }],
        created_by: Some("human".into()),
        description: None,
        slug: None,
        keys: None,
    };
    let preview = block_on(save_new_file(
        &HeldFolders::default(),
        None,
        request("Refund"),
        Some(true),
    ))
    .expect("a preview");
    assert_eq!(preview.slug, "capabilities/refund");
    assert!(!folder.has("capabilities/refund.md"));
    let made = block_on(save_new_file(
        &HeldFolders::default(),
        Some(folder.path()),
        request("Refund"),
        None,
    ))
    .expect("made");
    assert_eq!(folder.text("capabilities/refund.md"), made.text);
    assert!(made.text.contains("domain: billing\n"), "{}", made.text);
    let taken = block_on(save_new_file(
        &HeldFolders::default(),
        Some(folder.path()),
        request("Pay: by card"),
        None,
    ))
    .expect_err("the address is taken");
    assert!(taken.starts_with("already-exists: "), "{taken}");
    assert_eq!(folder.text("capabilities/pay-by-card.md"), "taken\n");
}

#[test]
fn a_rename_moves_the_note_and_its_referrers_and_reports_one_it_cannot_change() {
    let folder = Folder::with(&[
        ("elements/search.md", &node("search", "element")),
        (
            "capabilities/find.md",
            "---\nkind: capability\nelements: [elements/search]\n---\n\nSee [it](../elements/search.md).\n",
        ),
        (
            "capabilities/stuck.md",
            "---\nkind: capability\nrelates: [elements/search]\nrelation_notes:\n  elements/search: one\n  elements/lookup: two\n---\n",
        ),
    ]);
    let reply = block_on(save_rename(
        &HeldFolders::default(),
        folder.path(),
        "elements/search".into(),
        "elements/lookup".into(),
        Vec::new(),
        folder.seen("elements/search"),
        Some(true),
    ))
    .expect("renames");
    assert!(!folder.has("elements/search.md"));
    assert!(
        folder
            .text("elements/lookup.md")
            .contains("slug: elements/lookup\n")
    );
    assert_eq!(
        folder.text("capabilities/find.md"),
        "---\nkind: capability\nelements: [elements/lookup]\n---\n\nSee [it](../elements/lookup.md).\n"
    );
    assert_eq!(reply.written, ["elements/lookup", "capabilities/find"]);
    let stuck = reply
        .referrers
        .iter()
        .find(|referrer| referrer.slug == "capabilities/stuck")
        .expect("reported");
    assert!(stuck.failed);
    let case_only = block_on(save_rename(
        &HeldFolders::default(),
        folder.path(),
        "elements/lookup".into(),
        "elements/Lookup".into(),
        Vec::new(),
        folder.seen("elements/lookup"),
        None,
    ))
    .expect_err("the same file on macOS");
    assert!(case_only.starts_with("case-only-rename: "), "{case_only}");
}

#[test]
fn a_renamed_note_keeps_a_relation_to_the_note_whose_short_name_it_takes() {
    let folder = Folder::with(&[
        ("domains/login.md", &node("login", "domain")),
        (
            "capabilities/auth.md",
            "---\nkind: capability\ntitle: Auth\ndomain: login\n---\n",
        ),
        (
            "capabilities/pay.md",
            "---\nkind: capability\ndomain: login\ndependencies: [auth]\n---\n",
        ),
    ]);
    block_on(save_rename(
        &HeldFolders::default(),
        folder.path(),
        "capabilities/auth".into(),
        "capabilities/login".into(),
        Vec::new(),
        folder.seen("capabilities/auth"),
        Some(true),
    ))
    .expect("renames");
    let moved = folder.text("capabilities/login.md");
    assert!(moved.contains("domain: domains/login\n"), "{moved}");
    assert_eq!(
        folder.text("capabilities/pay.md"),
        "---\nkind: capability\ndomain: domains/login\ndependencies: [capabilities/login]\n---\n"
    );
}

/// The uids an older ticket on `named` has once `elements/search`, one of `notes`, was renamed here; asked
/// for until `is_enough` or for a second.
fn uids_after_the_rename(
    notes: &[(&str, &str)],
    named: &[&str],
    moves_referrers: bool,
    is_enough: impl Fn(usize) -> bool,
) -> Vec<ConceptUid> {
    let folder = Folder::with(notes);
    let git = std::process::Command::new("git")
        .args(["init", "-q"])
        .current_dir(&folder.root)
        .status();
    assert!(git.expect("Git runs").success());
    let store = TicketStore::of(&folder.root).expect("a store");
    let places = named.iter().map(|slug| Scope::of(slug).expect("a place"));
    let new = NewTicket {
        written_by: WrittenBy::Person,
        asked: "find it faster".into(),
        asked_is: AskedIs::TheirWords,
        title: None,
        plan: Plan {
            may_change: places.collect(),
            ..Plan::default()
        },
        taker: None,
    };
    let number = store.begin(&new).expect("written").ticket().number;
    block_on(save_rename(
        &HeldFolders::default(),
        folder.path(),
        "elements/search".into(),
        "elements/lookup".into(),
        Vec::new(),
        folder.seen("elements/search"),
        Some(moves_referrers),
    ))
    .expect("renames");
    let ends = std::time::Instant::now() + std::time::Duration::from_secs(1);
    loop {
        let Found::Ticket(ticket) = store.read(number).expect("there") else {
            panic!("no ticket");
        };
        let uids = ticket.concept_uids.into_iter();
        let uids: Vec<ConceptUid> = uids.map(|one| one.concept).collect();
        if is_enough(uids.len()) || std::time::Instant::now() > ends {
            return uids;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
}

#[test]
fn a_rename_tells_an_older_ticket_which_concept_it_meant_by_each_slug_it_had() {
    let note = format!("---\nuid: {UID_A}\nslug: elements/find\nkind: element\n---\n");
    let named = ["elements/search", "elements/find"];
    let meant = named.map(|slug| ConceptUid::of(slug, UID_A).expect("a uid"));
    for moves_referrers in [true, false] {
        let notes = [("elements/search.md", &*note)];
        let uids = uids_after_the_rename(&notes, &named, moves_referrers, |told| told == 2);
        assert_eq!(uids, meant);
    }
}

#[test]
fn a_rename_tells_no_ticket_a_uid_that_a_copy_of_the_note_has_too() {
    let note = format!("---\nuid: {UID_A}\nkind: element\n---\n");
    let notes = [("elements/search.md", &*note), ("elements/copy.md", &*note)];
    for moves_referrers in [true, false] {
        let uids = uids_after_the_rename(&notes, &["elements/search"], moves_referrers, |_| false);
        assert_eq!(uids, []);
    }
}

#[cfg(unix)]
#[test]
fn a_renamed_note_keeps_who_may_read_it() {
    use std::os::unix::fs::PermissionsExt;
    let folder = Folder::with(&[("elements/search.md", &node("search", "element"))]);
    let mode = |name: &str| {
        let facts = std::fs::metadata(folder.root.join(name)).expect("the file");
        facts.permissions().mode() & 0o7777
    };
    let private = std::fs::Permissions::from_mode(0o600);
    std::fs::set_permissions(folder.root.join("elements/search.md"), private).expect("a mode");
    block_on(save_rename(
        &HeldFolders::default(),
        folder.path(),
        "elements/search".into(),
        "elements/lookup".into(),
        Vec::new(),
        folder.seen("elements/search"),
        None,
    ))
    .expect("renames");
    assert_eq!(mode("elements/lookup.md"), 0o600);
}

#[test]
fn a_kind_change_in_place_moves_each_referrer_s_entry() {
    let folder = Folder::with(&[
        ("elements/search.md", &node("search", "element")),
        (
            "domains/look.md",
            "---\nkind: domain\ncapabilities: []\nelements: [elements/search]\n---\n",
        ),
    ]);
    let reply = block_on(save_frontmatter(
        &HeldFolders::default(),
        folder.path(),
        "elements/search".into(),
        vec![text("kind", "capability")],
        folder.seen("elements/search"),
        Some(true),
        None,
        None,
    ))
    .expect("reclassifies");
    assert_eq!(reply.written, ["elements/search", "domains/look"]);
    assert_eq!(
        folder.text("domains/look.md"),
        "---\nkind: domain\ncapabilities: [elements/search]\nelements: []\n---\n"
    );
    let moved = &reply.referrers[0].moved[0];
    assert_eq!(
        (moved.from.as_str(), moved.to.as_str()),
        ("elements", "capabilities")
    );
}

#[test]
fn the_slug_command_answers_the_editor_s_rule() {
    assert_eq!(
        vault_edit_slug("Pay: by card".into(), None),
        Ok("pay-by-card".into())
    );
    assert_eq!(
        vault_edit_slug("결제 흐름".into(), Some("domain".into())),
        Ok("domains/결제-흐름".into())
    );
    let refused = vault_edit_slug("!!!".into(), Some("element".into())).expect_err("no letters");
    assert!(refused.starts_with("invalid-title: "), "{refused}");
}

#[test]
fn a_relation_and_the_title_heading_change_with_the_keys_in_one_write() {
    let raw = format!(
        "---\nuid: {UID_A}\nslug: capabilities/pay\nkind: capability\ntitle: Pay\n---\n\n# Pay\n\nTakes money.\n"
    );
    let folder = Folder::with(&[("capabilities/pay.md", &raw)]);
    let reply = block_on(save_frontmatter(
        &HeldFolders::default(),
        folder.path(),
        "capabilities/pay".into(),
        vec![text("title", "Charge")],
        folder.seen("capabilities/pay"),
        None,
        Some(super::protocol::RelationRequest {
            from: None,
            to: Some(super::protocol::RelationSide {
                relation: "dependsOn".into(),
                target: "capabilities/card".into(),
                target_kind: Some("capability".into()),
            }),
            why: Some("Reads the card first.".into()),
        }),
        Some(super::protocol::HeadingRename {
            previous: "Pay".into(),
            next: "Charge".into(),
        }),
    ))
    .expect("written");
    assert_eq!(reply.written, ["capabilities/pay"]);
    let written = folder.text("capabilities/pay.md");
    assert!(written.contains("title: Charge\n"), "{written}");
    assert!(
        written.contains("dependencies: [capabilities/card]"),
        "{written}"
    );
    assert!(written.contains("Reads the card first."), "{written}");
    assert!(written.contains("\n# Charge\n"), "{written}");
}

#[test]
fn a_rename_leaves_a_referrer_that_is_not_utf8_as_it_was_and_reports_it() {
    let folder = Folder::with(&[("capabilities/x.md", &node("x", "capability"))]);
    let legacy = folder.root.join("capabilities/legacy.md");
    let mut bytes = b"---\nkind: capability\ndependencies:\n  - capabilities/x\n---\n\n".to_vec();
    bytes.extend([0xb0, 0xe1, b'\n']);
    std::fs::write(&legacy, &bytes).expect("a file");
    let reply = block_on(save_rename(
        &HeldFolders::default(),
        folder.path(),
        "capabilities/x".into(),
        "capabilities/y".into(),
        Vec::new(),
        folder.seen("capabilities/x"),
        Some(true),
    ))
    .expect("renamed");
    assert_eq!(std::fs::read(&legacy).expect("still there"), bytes);
    assert!(
        reply
            .referrers
            .iter()
            .any(|referrer| referrer.slug == "capabilities/legacy" && referrer.failed),
        "{:?}",
        reply.referrers
    );
    assert!(folder.has("capabilities/y.md"));
}

#[test]
fn a_project_starts_at_the_address_its_person_chose_with_the_form_s_keys() {
    let folder = Folder::with(&[]);
    let made = block_on(save_new_file(
        &HeldFolders::default(),
        Some(folder.path()),
        NewNodeRequest {
            kind: "project".into(),
            title: "Shop front".into(),
            domain: None,
            display_names: Vec::new(),
            created_by: Some("human".into()),
            description: None,
            slug: Some("store".into()),
            keys: Some(vec![text("owner", "Mina"), text("slug", "store")]),
        },
        None,
    ))
    .expect("made");
    assert_eq!(made.slug, "projects/store");
    let written = folder.text("projects/store.md");
    assert!(written.contains("title: Shop front\n"), "{written}");
    assert!(written.contains("owner: Mina\n"), "{written}");
    assert!(written.contains("slug: store\n"), "{written}");
}

#[test]
fn a_preview_names_the_referrers_a_kind_change_would_move_and_writes_nothing() {
    let domain = format!(
        "---\nuid: {UID_B}\nslug: domains/pay\nkind: domain\ntitle: Pay\ncapabilities: [capabilities/card]\n---\n"
    );
    let folder = Folder::with(&[
        ("capabilities/card.md", &node("card", "capability")),
        ("domains/pay.md", &domain),
    ]);
    let before = folder.text("capabilities/card.md");
    let reply = block_on(save_frontmatter(
        &HeldFolders::default(),
        folder.path(),
        "capabilities/card".into(),
        vec![text("kind", "element")],
        EditOf::Preview,
        Some(true),
        None,
        None,
    ))
    .expect("previewed");
    assert!(reply.written.is_empty());
    assert_eq!(folder.text("capabilities/card.md"), before);
    assert_eq!(folder.text("domains/pay.md"), domain);
    let pay = reply
        .referrers
        .iter()
        .find(|referrer| referrer.slug == "domains/pay")
        .expect("the domain names it");
    assert_eq!(pay.moved.len(), 1, "{:?}", pay.moved);
}

#[test]
fn a_held_text_gets_one_key_line_and_keeps_its_endings_and_body() {
    const HEAD: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    let mark = |held: &str| {
        vault_edit_text(held.into(), vec![text("evidence_checked", HEAD)]).expect("edited")
    };
    let doc = "---\nkind: capability\ntitle: Pay\n---\n\nPays one invoice.\n- Partial   \n";
    assert_eq!(
        mark(doc),
        doc.replace(
            "title: Pay\n",
            &format!("title: Pay\nevidence_checked: {HEAD}\n")
        )
    );
    let crlf = format!("\u{feff}{}", doc.replace('\n', "\r\n"));
    assert_eq!(
        mark(&crlf).replace(&format!("evidence_checked: {HEAD}\r\n"), ""),
        crlf
    );
    let tight = doc.replace("---\n\nPays", "---\nPays");
    assert_eq!(
        mark(&tight).replace(&format!("evidence_checked: {HEAD}\n"), ""),
        tight
    );
    let older =
        vault_edit_text(doc.into(), vec![text("evidence_checked", "b")]).expect("an older mark");
    assert_eq!(mark(&older), mark(doc));
    let refused = vault_edit_text(
        format!("---\nuid: {UID_A}\nkind: element\n---\n"),
        vec![text("uid", UID_B)],
    )
    .expect_err("an identity change");
    assert!(refused.starts_with("identity-uid"), "{refused}");
}
