use std::fs;
use std::path::Path;

use confined_files::VaultRoot;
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
