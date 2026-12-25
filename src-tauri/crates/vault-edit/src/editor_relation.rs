//! A relation the person adds, retypes, retargets or removes in the meaning editor, written with
//! the same line edits `add_relations` and `remove_relation` use, so the note reads as an agent's
//! write of that relation would. A relation is named as the editor names it (`isA`, `dependsOn`,
//! `contains`, `relates`); `isA` is stored under `broader:`, which no agent tool writes.

use answer_format::whitespace::trim;
use vault_document::{Document, ReferenceIndex, Resolution};

use crate::document_edit::EditRefusal;
use crate::editor_slug::editor_slug;
use crate::node_fields::NodeFields;
use crate::relation_keys::{RelationEdit, edit_relation, exists, notes_about, typed_containment};
use crate::value_edit::{Kept, edit_notes};

/// One side of a relation: its type in the editor's words, the node it leads to and that node's kind.
#[derive(Debug, Clone, Copy)]
pub struct EditorRelation<'a> {
    pub relation: &'a str,
    pub target: &'a str,
    pub target_kind: Option<&'a str>,
}

/// Every key a relation list may live under once written; a note stays while one still names it.
const RELATION_LISTS: [&str; 7] = [
    "broader",
    "dependencies",
    "contains",
    "relates",
    "domains",
    "capabilities",
    "elements",
];

fn without_folder_prefix(name: &str) -> &str {
    let name = trim(name);
    name.strip_prefix("ontology/").unwrap_or(name)
}

fn last_segment(name: &str) -> &str {
    name.rsplit('/').next().unwrap_or(name)
}

/// Whether a stored name leads to `target`: as the map reads it among `notes`, and by its spelling
/// when no note has the name.
fn names_target(notes: &ReferenceIndex<'_>, name: &str, target: &str) -> bool {
    match notes.lookup(name) {
        Resolution::Named(note, _) => note == target || notes.resolve(target) == Some(note),
        Resolution::Ambiguous(..) => false,
        Resolution::Unnamed => is_spelled_as(name, target),
    }
}

/// Whether `name` is the same path as `target`, or a bare name whose slug is the target's
/// last segment. Two different full paths never alias, or removing `elements/search` would also
/// strip `capabilities/search`.
fn is_spelled_as(name: &str, target: &str) -> bool {
    let name = without_folder_prefix(name);
    let target = without_folder_prefix(target);
    if name == target {
        return true;
    }
    if name.contains('/') && target.contains('/') {
        return false;
    }
    editor_slug(last_segment(name)) == editor_slug(last_segment(target))
}

/// The resolver `relation_keys` matches stored names with: a name meaning `target` resolves to it.
fn resolver_for<'a>(
    notes: &'a ReferenceIndex<'_>,
    target: &'a str,
) -> impl Fn(&str) -> Option<String> + 'a {
    move |name: &str| names_target(notes, name, target).then(|| target.to_string())
}

/// The key a relation is written under; `contains` takes the typed list when the kinds have one.
fn written_key(
    relation: &str,
    source_kind: Option<&str>,
    target_kind: Option<&str>,
) -> Option<&'static str> {
    Some(match relation {
        "isA" => "broader",
        "dependsOn" => "dependencies",
        "relates" => "relates",
        "contains" => typed_containment(source_kind, target_kind).unwrap_or("contains"),
        _ => return None,
    })
}

/// Every key an existing relation of this type may sit under, the written key first.
fn read_keys(
    relation: &str,
    source_kind: Option<&str>,
    target_kind: Option<&str>,
) -> Vec<&'static str> {
    let Some(key) = written_key(relation, source_kind, target_kind) else {
        return Vec::new();
    };
    let mut keys = vec![key];
    if relation == "contains" && key != "contains" {
        keys.push("contains");
    }
    keys
}

fn fields_of(text: &str) -> NodeFields {
    NodeFields::from_frontmatter(Document::from_text(text).frontmatter())
}

fn source_kind(text: &str) -> Option<String> {
    Document::from_text(text)
        .frontmatter()
        .text("kind")
        .map(str::to_string)
}

fn without_target(
    notes: &ReferenceIndex<'_>,
    text: &str,
    keys: &[&str],
    target: &str,
) -> Result<String, EditRefusal> {
    let resolver = resolver_for(notes, target);
    let edit = RelationEdit {
        remove: Some(target),
        add: None,
    };
    keys.iter().try_fold(text.to_string(), |text, key| {
        edit_relation(&text, key, &edit, &resolver)
    })
}

fn without_notes_about(
    notes: &ReferenceIndex<'_>,
    text: &str,
    target: &str,
) -> Result<String, EditRefusal> {
    let keep = |name: &str| {
        if names_target(notes, name, target) {
            Kept::Gone
        } else {
            Kept::Same
        }
    };
    Ok(edit_notes(text, &keep, None)?.text)
}

/// `raw` with the relation `to` written and, when `from` names another relation, that one taken
/// away. A stored name is read among `notes`, the vault's. `why` becomes the note about the target, written where a note about it already stands.
/// An unknown relation type changes nothing.
pub fn editor_relation_change(
    notes: &ReferenceIndex<'_>,
    raw: &str,
    from: Option<EditorRelation<'_>>,
    to: EditorRelation<'_>,
    why: &str,
) -> Result<String, EditRefusal> {
    let kind = source_kind(raw);
    let kind = kind.as_deref();
    let Some(key) = written_key(to.relation, kind, to.target_kind) else {
        return Ok(raw.to_string());
    };
    let mut text = raw.to_string();
    if let Some(from) = from {
        let same = from.relation == to.relation && names_target(notes, from.target, to.target);
        if !same {
            let keys = read_keys(from.relation, kind, from.target_kind.or(to.target_kind));
            text = without_target(notes, &text, &keys, from.target)?;
        }
    }
    let resolver = resolver_for(notes, to.target);
    let fields = fields_of(&text);
    let already = read_keys(to.relation, kind, to.target_kind)
        .iter()
        .any(|key| exists(&fields, key, to.target, &resolver));
    if !already {
        let edit = RelationEdit {
            remove: None,
            add: Some(to.target),
        };
        text = edit_relation(&text, key, &edit, &resolver)?;
    }
    if let Some(from) = from
        && !names_target(notes, from.target, to.target)
    {
        text = without_notes_about(notes, &text, from.target)?;
    }
    let why = trim(why);
    if !why.is_empty() {
        let held = notes_about(&Document::from_text(&text), to.target, &resolver);
        let name = held
            .iter()
            .find(|note| note.name == to.target)
            .or_else(|| held.first())
            .map_or_else(|| to.target.to_string(), |note| note.name.clone());
        text = edit_notes(&text, &|_: &str| Kept::Same, Some((&name, why)))?.text;
    }
    Ok(text)
}

/// `raw` without the relation, and without the notes about its target once no list names it.
pub fn editor_relation_removal(
    notes: &ReferenceIndex<'_>,
    raw: &str,
    relation: EditorRelation<'_>,
) -> Result<String, EditRefusal> {
    let kind = source_kind(raw);
    let keys = read_keys(relation.relation, kind.as_deref(), relation.target_kind);
    if keys.is_empty() {
        return Ok(raw.to_string());
    }
    let text = without_target(notes, raw, &keys, relation.target)?;
    let resolver = resolver_for(notes, relation.target);
    let fields = fields_of(&text);
    let still_named = RELATION_LISTS
        .iter()
        .any(|key| exists(&fields, key, relation.target, &resolver));
    if still_named {
        Ok(text)
    } else {
        without_notes_about(notes, &text, relation.target)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use vault_document::Names;

    const SOURCE: &str = "---\nuid: 0f1e2d3c-4b5a-4678-9abc-def012345678\nslug: capabilities/pay\nkind: capability\ntitle: Pay\nelements: []\n---\n\nPay.\n";

    /// A vault without a note, where a name is only its spelling.
    fn nowhere() -> ReferenceIndex<'static> {
        ReferenceIndex::new(&[])
    }

    #[test]
    fn a_stored_name_is_read_as_the_map_reads_it() {
        let names = [
            ("shop/pay-by-card", "capabilities/card-payment"),
            ("capabilities/seat", "capabilities/seat"),
            ("elements/seat", "elements/seat"),
        ];
        let notes = ReferenceIndex::of_names(names.map(|(slug, declared)| Names {
            slug: slug.into(),
            declared: Some(declared.into()),
            target: slug,
        }));
        let source = SOURCE.replace("elements: []", "relates: [capabilities/card-payment, seat]");
        let removed = |target: &str| {
            editor_relation_removal(&notes, &source, relation("relates", target, "capability"))
                .expect("removed")
        };
        assert_eq!(
            removed("shop/pay-by-card"),
            source.replace("capabilities/card-payment, seat", "seat")
        );
        assert_eq!(removed("capabilities/seat"), source, "either seat");
        let again = editor_relation_change(
            &notes,
            &source,
            None,
            relation("relates", "shop/pay-by-card", "capability"),
            "",
        );
        assert_eq!(again.expect("there already"), source);
    }

    fn relation<'a>(relation: &'a str, target: &'a str, kind: &'a str) -> EditorRelation<'a> {
        EditorRelation {
            relation,
            target,
            target_kind: Some(kind),
        }
    }

    #[test]
    fn a_new_dependency_is_written_with_its_reason() {
        let text = editor_relation_change(
            &nowhere(),
            SOURCE,
            None,
            relation("dependsOn", "capabilities/card", "capability"),
            "Takes the card first.",
        )
        .expect("written");
        let fields = fields_of(&text);
        assert_eq!(
            fields.get("dependencies"),
            Some(&crate::Setting::texts(["capabilities/card".to_string()]))
        );
        assert!(text.contains("relation_notes:"), "{text}");
        assert!(text.contains("Takes the card first."), "{text}");
    }

    #[test]
    fn contains_goes_to_the_typed_list_and_retyping_moves_the_edge() {
        let contained = editor_relation_change(
            &nowhere(),
            SOURCE,
            None,
            relation("contains", "elements/form", "element"),
            "",
        )
        .expect("written");
        assert!(
            contained.contains("elements: [elements/form]"),
            "{contained}"
        );
        let retyped = editor_relation_change(
            &nowhere(),
            &contained,
            Some(relation("contains", "elements/form", "element")),
            relation("relates", "elements/form", "element"),
            "",
        )
        .expect("retyped");
        assert!(retyped.contains("elements: []"), "{retyped}");
        assert!(
            retyped.contains("relates: [elements/form]")
                || retyped.contains("relates:\n  - elements/form"),
            "{retyped}"
        );
    }

    #[test]
    fn a_removal_takes_the_note_only_once_nothing_names_the_target() {
        let both = editor_relation_change(
            &nowhere(),
            SOURCE,
            None,
            relation("dependsOn", "capabilities/card", "capability"),
            "Why.",
        )
        .and_then(|text| {
            editor_relation_change(
                &nowhere(),
                &text,
                None,
                relation("relates", "capabilities/card", "capability"),
                "",
            )
        })
        .expect("written");
        let one_left = editor_relation_removal(
            &nowhere(),
            &both,
            relation("dependsOn", "capabilities/card", "capability"),
        )
        .expect("removed");
        assert!(one_left.contains("Why."), "{one_left}");
        let none_left = editor_relation_removal(
            &nowhere(),
            &one_left,
            relation("relates", "capabilities/card", "capability"),
        )
        .expect("removed");
        assert!(!none_left.contains("Why."), "{none_left}");
        assert!(!none_left.contains("capabilities/card"), "{none_left}");
    }

    const WIKI_PAGES: &str = "---\nuid: c9f6fc1b-8321-47ce-bd51-78b1f1c1389f\nslug: capabilities/wiki-pages\nkind: capability\ntitle: Wiki pages\ndomain: domains/meaning-layer\nelements: []\npath: mcp/src/library/wiki-schema.mjs\ndependencies: [elements/frontmatter-parser]\nrelation_notes: { elements/frontmatter-parser: \"wiki-schema.mjs imports parseFrontmatter from parser.mjs.\" }\n---\n\nA second page format in the same folder for prose that must cite its sources.\n";

    #[test]
    fn removing_the_only_entry_of_a_relation_list_takes_its_key_away() {
        let with_relates = WIKI_PAGES.replace(
            "relation_notes: {",
            "relates: [capabilities/library-workspace]\nrelation_notes: {",
        );
        let removed = editor_relation_removal(
            &nowhere(),
            &with_relates,
            relation("relates", "capabilities/library-workspace", "capability"),
        )
        .expect("removed");
        assert_eq!(removed, WIKI_PAGES);
    }

    #[test]
    fn removing_the_only_dependency_takes_its_only_reason_and_keeps_the_kind_s_list() {
        let removed = editor_relation_removal(
            &nowhere(),
            WIKI_PAGES,
            relation("dependsOn", "elements/frontmatter-parser", "element"),
        )
        .expect("removed");
        let expected = WIKI_PAGES
            .replace("dependencies: [elements/frontmatter-parser]\n", "")
            .replace(
                "relation_notes: { elements/frontmatter-parser: \"wiki-schema.mjs imports parseFrontmatter from parser.mjs.\" }\n",
                "",
            );
        assert_eq!(removed, expected);
    }

    #[test]
    fn a_bare_name_means_the_target_but_another_folder_does_not() {
        assert!(is_spelled_as("card", "capabilities/card"));
        assert!(is_spelled_as(
            "ontology/capabilities/card",
            "capabilities/card"
        ));
        assert!(!is_spelled_as("elements/card", "capabilities/card"));
    }
}
