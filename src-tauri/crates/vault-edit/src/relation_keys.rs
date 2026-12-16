//! Which frontmatter key holds which relation, and how a stored reference is matched to the node
//! it names. One edge is one edge however it was written: `depends_on:` is an alias of
//! `dependencies:`, a reference may be a last segment or a declared alias, and `contains` between
//! kinds that have a typed list is stored in that list.

use answer_format::whitespace::trim;
use vault_document::Document;

use crate::document_edit::{EditRefusal, KeyChange, edit_frontmatter};
use crate::held_value::{HeldNote, HeldValue, Written, held_notes};
use crate::new_node::array_defaults;
use crate::node_fields::NodeFields;
use crate::setting::Setting;
use crate::value_edit::{Emptied, Kept, edit_list};

/// The relation types a write may name.
pub const WRITE_RELATION_TYPES: [&str; 8] = [
    "depends_on",
    "relates",
    "contains",
    "describes",
    "domains",
    "capabilities",
    "elements",
    "domain",
];

/// The frontmatter key a relation type is stored under.
pub fn relation_key(relation_type: &str) -> Option<&'static str> {
    Some(match relation_type {
        "depends_on" => "dependencies",
        "relates" => "relates",
        "contains" => "contains",
        "describes" => "describes",
        "domains" => "domains",
        "capabilities" => "capabilities",
        "elements" => "elements",
        "domain" => "domain",
        _ => return None,
    })
}

/// Which node a name means. The server answers from the vault's documents.
pub trait NameResolver {
    fn resolve(&self, name: &str) -> Option<String>;
}

impl<F: Fn(&str) -> Option<String>> NameResolver for F {
    fn resolve(&self, name: &str) -> Option<String> {
        self(name)
    }
}

fn alias_keys(key: &str) -> &'static [&'static str] {
    if key == "dependencies" {
        &["depends_on"]
    } else {
        &[]
    }
}

/// The entries of a relation list under its key and its aliases, as written.
fn refs_for(fields: &NodeFields, key: &str) -> Vec<Setting> {
    std::iter::once(key)
        .chain(alias_keys(key).iter().copied())
        .filter_map(|name| match fields.get(name) {
            Some(Setting::List(items)) => Some(items.clone()),
            _ => None,
        })
        .flatten()
        .collect()
}

fn ref_matches(resolver: &dyn NameResolver, stored: &Setting, canonical: &str) -> bool {
    let Setting::Text(text) = stored else {
        return false;
    };
    names_node(resolver, text, canonical)
}

fn names_node(resolver: &dyn NameResolver, name: &str, canonical: &str) -> bool {
    let candidate = trim(name);
    !candidate.is_empty()
        && (candidate == canonical || resolver.resolve(candidate).as_deref() == Some(canonical))
}

pub fn exists(
    fields: &NodeFields,
    key: &str,
    canonical: &str,
    resolver: &dyn NameResolver,
) -> bool {
    if key == "domain" {
        return fields
            .get("domain")
            .is_some_and(|stored| ref_matches(resolver, stored, canonical));
    }
    refs_for(fields, key)
        .iter()
        .any(|stored| ref_matches(resolver, stored, canonical))
}

/// What a write makes of one relation list.
pub struct RelationEdit<'a> {
    /// The node the edge that goes away leads to.
    pub remove: Option<&'a str>,
    /// The node the new edge leads to.
    pub add: Option<&'a str>,
}

/// `raw` with the relation list `key` edited by its lines. A list written under the alias of the
/// key moves to the key when nothing but its items would move, and is edited where it is when it
/// holds a comment or a line no reader gives back. A list emptied by a removal is left as creation
/// writes that key: `[]` for a list the kind always carries, otherwise the key goes.
pub fn edit_relation(
    raw: &str,
    key: &str,
    edit: &RelationEdit<'_>,
    resolver: &dyn NameResolver,
) -> Result<String, EditRefusal> {
    let keep = |name: &str| match edit.remove {
        Some(target) if names_node(resolver, name, target) => Kept::Gone,
        _ => Kept::Same,
    };
    let mut text = raw.to_string();
    let mut add: Vec<String> = edit.add.map(str::to_string).into_iter().collect();
    for alias in alias_keys(key) {
        let document = Document::from_text(&text);
        if let Some(items) = movable_items(&document, alias) {
            add.extend(items.into_iter().filter(|name| keep(name) == Kept::Same));
            text = edit_frontmatter(&text, &[KeyChange::remove(*alias)])?;
        } else {
            text = edit_list(&text, alias, &keep, &[], Emptied::NoKey)?;
        }
    }
    let document = Document::from_text(&text);
    let kind = document.frontmatter().text("kind").unwrap_or_default();
    let when_empty = if array_defaults(kind).contains(&key) {
        Emptied::EmptyValue
    } else {
        Emptied::NoKey
    };
    edit_list(&text, key, &keep, &add, when_empty)
}

/// The items of the list `key` when its lines hold nothing else, so they can be written elsewhere.
fn movable_items(document: &Document, key: &str) -> Option<Vec<String>> {
    let held = HeldValue::of(document, key).filter(|held| !held.repeated)?;
    let lines = document.raw().get(held.lines)?.lines().count();
    let is_bare = match &held.written {
        Written::Blank | Written::FlowList => lines == 1,
        Written::BlockList(entries) => lines == entries.len() + 1,
        _ => false,
    };
    is_bare.then(|| {
        document
            .frontmatter()
            .list(key)
            .unwrap_or_default()
            .to_vec()
    })
}

/// The notes of a node that are about `canonical`, however each names it.
pub fn notes_about(
    document: &Document,
    canonical: &str,
    resolver: &dyn NameResolver,
) -> Vec<HeldNote> {
    held_notes(document)
        .into_iter()
        .filter(|note| names_node(resolver, &note.name, canonical))
        .collect()
}

/// The typed list `contains` stands for between two kinds, when they have one: a project holds
/// domains, a domain holds capabilities, so the edge is written in the vocabulary of the lists.
pub fn typed_containment(from_kind: Option<&str>, to_kind: Option<&str>) -> Option<&'static str> {
    let holders: &[&str] = match to_kind? {
        "domain" => &["project"],
        "capability" => &["project", "domain"],
        "element" => &["project", "domain", "capability"],
        _ => return None,
    };
    let list = match to_kind? {
        "domain" => "domains",
        "capability" => "capabilities",
        _ => "elements",
    };
    holders.contains(&from_kind?).then_some(list)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn contains_between_kinds_with_a_typed_list_is_stored_in_that_list() {
        assert_eq!(
            typed_containment(Some("project"), Some("domain")),
            Some("domains")
        );
        assert_eq!(
            typed_containment(Some("domain"), Some("capability")),
            Some("capabilities")
        );
        assert_eq!(
            typed_containment(Some("capability"), Some("element")),
            Some("elements")
        );
        assert_eq!(typed_containment(Some("element"), Some("domain")), None);
        assert_eq!(typed_containment(Some("domain"), Some("document")), None);
        assert_eq!(typed_containment(None, Some("domain")), None);
    }

    fn removed(raw: &str, key: &str, target: &str) -> Result<String, EditRefusal> {
        let edit = RelationEdit {
            remove: Some(target),
            add: None,
        };
        edit_relation(raw, key, &edit, &|_: &str| None)
    }

    fn added(raw: &str, key: &str, target: &str) -> Result<String, EditRefusal> {
        let edit = RelationEdit {
            remove: None,
            add: Some(target),
        };
        edit_relation(raw, key, &edit, &|_: &str| None)
    }

    #[test]
    fn a_removal_leaves_the_list_as_creation_would_and_folds_the_alias() {
        for (raw, key, after) in [
            (
                "---\nkind: domain\ndepends_on: [x]\n---\n",
                "dependencies",
                "---\nkind: domain\n---\n",
            ),
            (
                "---\nkind: domain\ncapabilities: [x]\n---\n",
                "capabilities",
                "---\nkind: domain\ncapabilities: []\n---\n",
            ),
            (
                "---\nkind: domain\ndepends_on:\n  - x\n  - y\ndependencies: [a]\n---\n",
                "dependencies",
                "---\nkind: domain\ndependencies: [a, y]\n---\n",
            ),
        ] {
            assert_eq!(removed(raw, key, "x").as_deref(), Ok(after), "{raw}");
        }
    }

    #[test]
    fn an_alias_list_with_a_comment_is_edited_where_it_is() {
        let raw =
            "---\nkind: domain\ndepends_on:\n  # the order of the launch\n  - x\n  - y\n---\n";
        assert_eq!(
            removed(raw, "dependencies", "x").as_deref(),
            Ok("---\nkind: domain\ndepends_on:\n  # the order of the launch\n  - y\n---\n")
        );
        assert_eq!(
            added(raw, "dependencies", "z").as_deref(),
            Ok(
                "---\nkind: domain\ndepends_on:\n  # the order of the launch\n  - x\n  - y\ndependencies: [z]\n---\n"
            )
        );
    }
}
