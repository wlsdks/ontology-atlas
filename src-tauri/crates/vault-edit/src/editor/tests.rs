use std::fs;
use std::path::Path;

use confined_files::VaultRoot;
use vault_document::schema::{Currentness, review_currentness, review_digest};
use vault_document::{DocumentCache, LoadedDocument, LoadedVault};

use super::*;
use crate::document_edit::KeyChange;
use crate::setting::Setting;

fn set(key: &str, value: Setting) -> KeyChange {
    KeyChange::set(key, value)
}

#[test]
fn a_note_reserved_for_a_person_saves_from_the_editor() {
    let raw = "---\nuid: 0f1e2d3c-4b5a-4678-9abc-def012345678\nkind: element\ntitle: Held\nreview_state: human_decides\nreview_note: wait for me\n---\n\nOld body\n";
    let edited = editor_edit_frontmatter(raw, &[set("title", Setting::text("Decided"))]);
    assert_eq!(
        edited,
        "---\nuid: 0f1e2d3c-4b5a-4678-9abc-def012345678\nkind: element\ntitle: Decided\nreview_state: human_decides\nreview_note: wait for me\n---\n\nOld body\n"
    );
    let bodied = editor_replace_body(raw, "New body\n");
    assert_eq!(
        bodied,
        "---\nuid: 0f1e2d3c-4b5a-4678-9abc-def012345678\nkind: element\ntitle: Held\nreview_state: human_decides\nreview_note: wait for me\n---\n\nNew body\n"
    );
}

#[test]
fn a_plain_note_stays_plain() {
    assert_eq!(editor_replace_body("# Old\n\ntext\n", "# New\n"), "# New\n");
    assert_eq!(
        editor_replace_body("\u{FEFF}# Old\r\ntext\r\n", "# New\nline\n"),
        "\u{FEFF}# New\r\nline\r\n"
    );
    assert_eq!(
        editor_replace_body("---\r\nuid: x\r\n---\r\n\r\na\rb\r\n", "a\rb\nc\n")
            .matches("\r\n")
            .count(),
        6,
        "a lone return costs no line its ending"
    );
    assert_eq!(editor_replace_body("# Old\n", ""), "");
    let added = editor_edit_frontmatter(
        "# Heading\r\n\r\ntext\r\n",
        &[set("kind", Setting::text("domain"))],
    );
    assert_eq!(
        added,
        "---\r\nkind: domain\r\n---\r\n\r\n# Heading\r\n\r\ntext\r\n"
    );
    let emptied = editor_edit_frontmatter(&added, &[KeyChange::remove("kind")]);
    assert_eq!(emptied, "# Heading\r\n\r\ntext\r\n");
}

#[test]
fn an_unclosed_block_is_text_under_a_new_block_and_a_body_replaces_it_whole() {
    let raw = "---\nslug: elements/open\nkind: element\n\nBody\n";
    assert_eq!(
        editor_edit_frontmatter(raw, &[set("title", Setting::text("T"))]),
        "---\ntitle: T\n---\n\n---\nslug: elements/open\nkind: element\n\nBody\n"
    );
    assert_eq!(editor_replace_body(raw, "# New\n"), "# New\n");
}

#[test]
fn a_patch_the_agent_refuses_replaces_the_lines_the_person_saw() {
    let raw = "---\nkind: element\nrelates:\n  - elements/a\n    words under the item\n---\n";
    assert!(patch_frontmatter(raw, &[set("relates", Setting::texts(["elements/b"]))]).is_err());
    assert_eq!(
        editor_edit_frontmatter(raw, &[set("relates", Setting::texts(["elements/b"]))]),
        "---\nkind: element\nrelates: [elements/b]\n---\n"
    );
}

#[test]
fn a_graph_list_is_stored_as_an_agent_stores_it() {
    let raw = "---\nkind: element\n---\n\nBody\n";
    assert_eq!(
        editor_edit_frontmatter(
            raw,
            &[set(
                "relates",
                Setting::texts([" elements/z", "elements/a", "elements/z"])
            )]
        ),
        "---\nkind: element\nrelates: [elements/a, elements/z]\n---\n\nBody\n"
    );
}

#[test]
fn a_new_node_has_the_agent_s_shape_with_the_editor_s_slug_and_no_unknown_author() {
    let uid = "0f1e2d3c-4b5a-4678-9abc-def012345678";
    let made = editor_new_node(
        &EditorNewNode {
            kind: "capability".into(),
            title: "  Pay: by card ".into(),
            domain: Some("Billing".into()),
            display_names: vec![
                ("ko".into(), " 카드 결제 ".into()),
                ("eng".into(), "x".into()),
            ],
            created_by: Some("human".into()),
            description: Some("Takes a card.".into()),
            slug: None,
        },
        uid,
    )
    .expect("a capability");
    assert_eq!(made.slug, "capabilities/pay-by-card");
    assert_eq!(
        made.text,
        format!(
            "---\nuid: {uid}\nslug: capabilities/pay-by-card\nkind: capability\ntitle: \"Pay: by card\"\ndisplay_ko: 카드 결제\ndomain: billing\nelements: []\ncreated_by: human\n---\n\n# Pay: by card\n\nTakes a card.\n"
        )
    );
    let unknown = editor_new_node(
        &EditorNewNode {
            kind: "element".into(),
            title: "결제 흐름".into(),
            ..EditorNewNode::default()
        },
        uid,
    )
    .expect("an element");
    assert_eq!(unknown.slug, "elements/결제-흐름");
    assert!(!unknown.text.contains("created_by"), "{}", unknown.text);
    assert_eq!(
        editor_new_node(
            &EditorNewNode {
                kind: "element".into(),
                title: "!!!".into(),
                ..EditorNewNode::default()
            },
            uid
        ),
        Err(EditorNewNodeRefusal::EmptySlug)
    );
}

#[test]
fn a_moved_note_takes_its_new_slug_only_when_it_held_the_old_one() {
    let mirrored = "---\nslug: elements/old\nkind: element\n---\n";
    assert_eq!(
        editor_moved_self(mirrored, "elements/old", "elements/new", &[]),
        "---\nslug: elements/new\nkind: element\n---\n"
    );
    let alias = "---\nslug: something-else\nkind: element\n---\n";
    assert_eq!(
        editor_moved_self(alias, "elements/old", "elements/new", &[]),
        alias
    );
    let linking = "---\nslug: elements/old\n---\n\n[Cart](../capabilities/cart.md)\n";
    assert_eq!(
        editor_moved_self(linking, "elements/old", "new", &[]),
        "---\nslug: new\n---\n\n[Cart](capabilities/cart.md)\n"
    );
}

#[test]
fn a_kind_change_is_read_from_the_note() {
    let raw = "---\nkind: element\n---\n";
    assert_eq!(
        editor_kind_change(raw, &[set("kind", Setting::text("capability"))]),
        Some("capability".to_string())
    );
    assert_eq!(
        editor_kind_change(raw, &[set("kind", Setting::text("element"))]),
        None
    );
}

#[expect(
    clippy::disallowed_methods,
    reason = "a test plants its vault's files before vault-edit reads them"
)]
fn vault(folder: &Path, files: &[(&str, &str)]) -> Vec<LoadedDocument> {
    for (name, text) in files {
        let path = folder.join(name);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("folder");
        }
        fs::write(path, text).expect("file");
    }
    let root = VaultRoot::open(folder).expect("vault");
    LoadedVault::load(&root, &DocumentCache::new())
        .expect("reads")
        .documents()
        .to_vec()
}

#[test]
fn a_rename_moves_links_as_the_reader_resolves_them_and_reports_a_referrer_it_cannot_change() {
    let folder = tempfile::tempdir().expect("a folder");
    let documents = vault(
        folder.path(),
        &[
            (
                "elements/search.md",
                "---\nkind: element\ntitle: Search\n---\n",
            ),
            (
                "capabilities/find.md",
                "---\nkind: capability\nelements: [elements/search]\n---\n\nSee [search](../elements/search.md#top) and [[elements/search|it]].\n",
            ),
            (
                "ontology/domains/look.md",
                "---\nkind: domain\n---\n\nInside: [[elements/search]].\n",
            ),
            (
                "notes/plain.md",
                "Text with [x](https://e.com/elements/search.md).\n",
            ),
            (
                "capabilities/broken.md",
                "---\nkind: capability\nrelates: [elements/search]\nrelation_notes:\n  elements/search: one\n  capabilities/search: two\n---\n",
            ),
        ],
    );
    let plan = editor_plan_redirect(&documents, "elements/search", "capabilities/search", None);
    let text_of = |slug: &str| {
        plan.referrers
            .iter()
            .find(|referrer| referrer.source.slug == slug)
            .map(|referrer| referrer.text.clone())
    };
    assert_eq!(
        text_of("capabilities/find").as_deref(),
        Some(
            "---\nkind: capability\nelements: [capabilities/search]\n---\n\nSee [search](search.md#top) and [[capabilities/search|it]].\n"
        )
    );
    assert_eq!(
        text_of("ontology/domains/look"),
        None,
        "the nested link names ontology/elements/search"
    );
    assert_eq!(text_of("notes/plain"), None);
    assert_eq!(plan.failed, ["capabilities/broken"]);
}

#[test]
fn a_kind_change_moves_each_holder_s_entry_and_says_where() {
    let folder = tempfile::tempdir().expect("a folder");
    let documents = vault(
        folder.path(),
        &[
            (
                "elements/search.md",
                "---\nkind: element\ntitle: Search\n---\n",
            ),
            (
                "domains/look.md",
                "---\nkind: domain\ncapabilities: []\nelements: [elements/search]\n---\n",
            ),
        ],
    );
    let plan = editor_plan_redirect(
        &documents,
        "elements/search",
        "elements/search",
        Some("capability"),
    );
    let referrer = plan.referrers.first().expect("the domain lists it");
    assert_eq!(
        referrer.text,
        "---\nkind: domain\ncapabilities: [elements/search]\nelements: []\n---\n"
    );
    assert_eq!(
        referrer.moved,
        [MovedEntry {
            reference: "elements/search".into(),
            from: "elements",
            to: "capabilities"
        }]
    );
}

#[test]
fn a_rename_follows_the_title_heading_only_when_it_names_the_old_title() {
    let raw = "---\ntitle: Pay\n---\n\n# Pay\n\nTakes money.\n";
    assert_eq!(
        editor_rename_heading(raw, "Pay", "Charge"),
        "---\ntitle: Pay\n---\n\n# Charge\n\nTakes money.\n"
    );
    assert_eq!(editor_rename_heading(raw, "Refund", "Charge"), raw);
    assert_eq!(
        editor_rename_heading("Plain.\n", "Plain.", "Other"),
        "Plain.\n"
    );
}

#[test]
fn a_renamed_title_heading_keeps_the_line_ending_and_the_mark_of_its_file() {
    let raw = "\u{feff}---\r\ntitle: Pay\r\n---\r\n\r\n# Pay\r\n\r\nTakes money.\r\n";
    assert_eq!(
        editor_rename_heading(raw, "Pay", "Charge"),
        raw.replace("# Pay", "# Charge")
    );
}

const OWN: &str = "0f1e2d3c-4b5a-4678-9abc-def012345678";
const FRESH: &str = "1f1e2d3c-4b5a-4678-9abc-def012345678";

struct OneUid;

impl NodeUids for OneUid {
    fn mint(&self) -> String {
        FRESH.to_string()
    }
}

fn element(uid_line: &str, body: &str) -> String {
    format!("---\nkind: element\ntitle: A\n{uid_line}---\n\n{body}\n")
}

fn identified(before: Option<&str>, after: &str) -> Result<String, IdentityRefusal> {
    identified_among(&[], before, after)
}

fn identified_among(
    others: &[LoadedDocument],
    before: Option<&str>,
    after: &str,
) -> Result<String, IdentityRefusal> {
    editor_identify("elements/a", before, after.to_string(), &OneUid, || {
        Ok::<_, IdentityRefusal>(others.to_vec())
    })
    .map_err(|error| match error {
        EditorIdentityError::Refused(refusal) | EditorIdentityError::OthersUnread(refusal) => {
            refusal
        }
    })
}

#[test]
fn a_node_written_by_hand_is_given_a_uid_by_its_first_save_and_keeps_every_word() {
    let given = element(&format!("uid: {FRESH}\n"), "Mine");
    for before in [Some(element("", "Old")), Some("Just a note\n".into()), None] {
        let saved = identified(before.as_deref(), &element("", "Mine")).expect("a save");
        assert_eq!(saved, given, "over {before:?}");
    }
    let blank = identified(None, &element("uid:\n", "Mine")).expect("a blank line filled");
    assert_eq!(blank, given);
}

#[test]
fn an_approval_still_stands_when_its_save_gives_the_note_a_uid() {
    let standing = |text: &str| {
        let note = Document::from_text(text);
        review_currentness(note.frontmatter(), &note.body())
    };
    let unmarked = Document::from_text(&element("", "Mine"));
    let digest = review_digest(unmarked.frontmatter(), &unmarked.body());
    let approved = |digest: &str| {
        element(
            &format!("review_state: confirmed\nreviewed_digest: {digest}\n"),
            "Mine",
        )
    };
    let saved = identified(Some(&element("", "Mine")), &approved(&digest)).expect("a save");
    assert!(saved.contains(FRESH));
    assert_eq!(standing(&saved), Currentness::Current);

    let of_other_words = "a".repeat(32);
    let saved = identified(None, &approved(&of_other_words)).expect("a save");
    assert!(
        saved.contains(&of_other_words),
        "never made to fit: {saved}"
    );
    assert_eq!(standing(&saved), Currentness::ChangedSinceReview);
}

#[test]
fn a_text_older_than_the_note_s_uid_takes_it_back() {
    let own = format!("uid: {OWN}\n");
    let before = element(&own, "Old");
    assert_eq!(
        identified(Some(&before), &element("", "Mine")),
        Ok(element(&own, "Mine"))
    );
}

#[test]
fn a_copied_note_whose_uid_line_is_taken_out_gets_a_uid_of_its_own() {
    let own = format!("uid: {OWN}\n");
    let copy = element(&own, "Old");
    let folder = tempfile::tempdir().expect("a folder");
    let both = vault(
        folder.path(),
        &[("elements/a.md", &copy), ("elements/original.md", &copy)],
    );
    let words = identified_among(&both, Some(&copy), &element(&own, "Mine"));
    assert_eq!(words, Ok(element(&own, "Mine")), "words alone still save");
    assert_eq!(
        identified_among(&both, Some(&copy), &element("", "Mine")),
        Ok(element(&format!("uid: {FRESH}\n"), "Mine"))
    );
    assert!(matches!(
        identified_among(&both, Some(&element("", "Old")), &element(&own, "Mine")),
        Err(IdentityRefusal::Collision { .. })
    ));
}

#[test]
fn a_uid_that_was_no_identity_is_replaced_by_taking_its_line_out() {
    let broken = element("uid: a-1\n", "Old");
    for line in ["uid: a-1\n", "uid: 12\n", "uid: [a]\n"] {
        assert!(
            matches!(
                identified(Some(&broken), &element(line, "Mine")),
                Err(IdentityRefusal::Malformed(_))
            ),
            "{line}"
        );
    }
    assert_eq!(
        identified(Some(&broken), &element("", "Mine")),
        Ok(element(&format!("uid: {FRESH}\n"), "Mine"))
    );
}

#[test]
fn another_uid_than_the_note_s_is_refused_and_a_plain_note_is_given_none() {
    let before = element(&format!("uid: {OWN}\n"), "Old");
    let other = element(&format!("uid: {FRESH}\n"), "Mine");
    assert_eq!(
        identified(Some(&before), &other),
        Err(IdentityRefusal::Immutable)
    );
    assert_eq!(
        identified(Some("A note\n"), "A longer note\n"),
        Ok("A longer note\n".into())
    );
}

#[test]
fn a_concept_whose_block_was_broken_is_refused_by_what_is_missing() {
    let before = element(&format!("uid: {OWN}\n"), "Old");
    let unclosed = before.replace("---\n\nOld", "\nOld");
    for after in [
        "No longer a node\n",
        unclosed.as_str(),
        "---\ntitle: A\n---\n\nOld\n",
    ] {
        assert_eq!(
            identified(Some(&before), after),
            Err(IdentityRefusal::KindGone),
            "{after}"
        );
    }
    assert!(editor_identity_error(&IdentityRefusal::KindGone).starts_with("identity-kind: "));
}
