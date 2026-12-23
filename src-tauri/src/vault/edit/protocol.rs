//! What the editor and its save commands say to each other, written once here; the TypeScript copy
//! in `src/shared/lib/vault-folder/native-vault/vault-edit-protocol.ts` is generated from these
//! types (`bindings_tests.rs`).

use serde::{Deserialize, Serialize};
#[cfg(test)]
use ts_rs::TS;
use vault_edit::{KeyChange, Setting};

/// A value inside a one-level map.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(untagged)]
pub(crate) enum MemberValue {
    Flag(bool),
    Number(f64),
    Text(String),
}

/// One member of a map value, in the order the editor gives it.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(deny_unknown_fields)]
pub(crate) struct MapMember {
    pub key: String,
    pub value: MemberValue,
}

/// What a key is set to; `null` removes it.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(untagged)]
pub(crate) enum KeyValue {
    Removed(()),
    Flag(bool),
    Number(f64),
    Text(String),
    Texts(Vec<String>),
    Map(Vec<MapMember>),
}

/// One key the editor sets or removes, in order.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(deny_unknown_fields)]
pub(crate) struct KeyUpdate {
    pub key: String,
    pub value: KeyValue,
}

impl KeyUpdate {
    pub(crate) fn change(&self) -> KeyChange {
        let member = |value: &MemberValue| match value {
            MemberValue::Flag(flag) => Setting::Bool(*flag),
            MemberValue::Number(number) => Setting::Number(*number),
            MemberValue::Text(text) => Setting::text(text),
        };
        let value = match &self.value {
            KeyValue::Removed(()) => return KeyChange::remove(self.key.clone()),
            KeyValue::Flag(flag) => Setting::Bool(*flag),
            KeyValue::Number(number) => Setting::Number(*number),
            KeyValue::Text(text) => Setting::text(text),
            KeyValue::Texts(items) => Setting::texts(items.iter().cloned()),
            KeyValue::Map(members) => Setting::Map(
                members
                    .iter()
                    .map(|entry| (entry.key.clone(), member(&entry.value)))
                    .collect(),
            ),
        };
        KeyChange::set(self.key.clone(), value)
    }
}

/// One side of a relation the meaning editor writes: its type in the editor's words (`isA`,
/// `dependsOn`, `contains`, `relates`), the node it leads to and that node's kind.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct RelationSide {
    pub relation: String,
    pub target: String,
    #[cfg_attr(test, ts(optional))]
    pub target_kind: Option<String>,
}

/// A relation written with a key edit: `to` is written, replacing `from` when it is another one;
/// `from` alone is removed. `why` becomes the note about `to`'s target.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct RelationRequest {
    #[cfg_attr(test, ts(optional))]
    pub from: Option<RelationSide>,
    #[cfg_attr(test, ts(optional))]
    pub to: Option<RelationSide>,
    #[serde(default)]
    #[cfg_attr(test, ts(optional))]
    pub why: Option<String>,
}

/// The title heading a rename follows: renamed only while it still reads `previous`.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct HeadingRename {
    pub previous: String,
    pub next: String,
}

/// What a key edit carries besides its keys, read as `vault_edit::EditorAlongside`.
pub(crate) fn alongside<'a>(
    relation: Option<&'a RelationRequest>,
    heading: Option<&'a HeadingRename>,
) -> vault_edit::EditorAlongside<'a> {
    let side = |side: &'a RelationSide| vault_edit::EditorRelation {
        relation: &side.relation,
        target: &side.target,
        target_kind: side.target_kind.as_deref(),
    };
    vault_edit::EditorAlongside {
        relation_from: relation.and_then(|request| request.from.as_ref()).map(side),
        relation_to: relation.and_then(|request| request.to.as_ref()).map(side),
        why: relation
            .and_then(|request| request.why.as_deref())
            .unwrap_or(""),
        heading: heading.map(|rename| (rename.previous.as_str(), rename.next.as_str())),
    }
}

/// An entry a kind change moved from one of a referrer's lists to another.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct MovedListEntry {
    pub reference: String,
    pub from: String,
    pub to: String,
}

/// An entry a kind change left where it was, because the referrer keeps no list for the new kind.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct KeptListEntry {
    pub reference: String,
    /// `domains`, `capabilities`, `elements` or `domain`.
    pub key: String,
}

/// What a rename or a kind change did to one note that names the changed one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct ReferrerOutcome {
    pub slug: String,
    pub moved: Vec<MovedListEntry>,
    pub kept: Vec<KeptListEntry>,
    /// It could not be read or rewritten, or its write failed; the file is as it was.
    pub failed: bool,
}

/// What a save wrote.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct EditReply {
    /// Every note this save wrote, the saved one first; empty when nothing changed.
    pub written: Vec<String>,
    /// The exact text the saved note was given; absent when a key or body save wrote nothing, and
    /// after a rename.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub text: Option<String>,
    pub referrers: Vec<ReferrerOutcome>,
}

/// A note's display name in one locale.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(deny_unknown_fields)]
pub(crate) struct DisplayName {
    pub locale: String,
    pub name: String,
}

/// A node a person creates.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct NewNodeRequest {
    pub kind: String,
    pub title: String,
    #[cfg_attr(test, ts(optional))]
    pub domain: Option<String>,
    #[serde(default)]
    pub display_names: Vec<DisplayName>,
    /// `human` from a screen that proves a person; absent is unknown.
    #[cfg_attr(test, ts(optional))]
    pub created_by: Option<String>,
    /// Text after the title heading.
    #[cfg_attr(test, ts(optional))]
    pub description: Option<String>,
    /// The last part of the address a person chose; absent takes it from the title.
    #[cfg_attr(test, ts(optional))]
    pub slug: Option<String>,
    /// Further keys the note starts with, set after the kind's own.
    #[cfg_attr(test, ts(optional))]
    pub keys: Option<Vec<KeyUpdate>>,
}

impl NewNodeRequest {
    pub(crate) fn node(&self) -> vault_edit::EditorNewNode {
        vault_edit::EditorNewNode {
            kind: self.kind.clone(),
            title: self.title.clone(),
            domain: self.domain.clone(),
            display_names: self
                .display_names
                .iter()
                .map(|display| (display.locale.clone(), display.name.clone()))
                .collect(),
            created_by: self.created_by.clone(),
            description: self.description.clone(),
            slug: self.slug.clone(),
        }
    }
}

/// A new note: where it is and what it holds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct NewFileReply {
    pub slug: String,
    pub text: String,
}

/// Why a save was refused, as the code a screen branches on; the words follow after `: `.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(test, derive(TS))]
#[cfg_attr(test, ts(rename_all = "kebab-case"))]
pub(crate) enum EditErrorCode {
    /// `uid:` would change, or is not a lowercase UUIDv4.
    IdentityUid,
    /// `merged_uids:` would change; it belongs to a merge.
    #[expect(
        dead_code,
        reason = "named for the screens; `vault_edit::editor_identity_error` writes the answer"
    )]
    IdentityHistory,
    /// The `kind:` line went, and the note's `uid:` with it.
    #[expect(
        dead_code,
        reason = "named for the screens; `vault_edit::editor_identity_error` writes the answer"
    )]
    IdentityKind,
    /// A note already has the address.
    AlreadyExists,
    /// The old and new address differ only in letter case.
    CaseOnlyRename,
    /// The title is empty, gives no slug or names a kind that cannot be created.
    InvalidTitle,
    /// A relation edit would lose text no reader shows, such as a note of several lines.
    EditRefused,
}

impl EditErrorCode {
    /// The `identity-` codes are given by `vault_edit::editor_identity_error`.
    pub(crate) fn code(self) -> &'static str {
        match self {
            Self::IdentityUid => "identity-uid",
            Self::IdentityHistory => "identity-history",
            Self::IdentityKind => "identity-kind",
            Self::AlreadyExists => "already-exists",
            Self::CaseOnlyRename => "case-only-rename",
            Self::InvalidTitle => "invalid-title",
            Self::EditRefused => "edit-refused",
        }
    }

    pub(crate) fn with(self, words: impl std::fmt::Display) -> String {
        format!("{}: {words}", self.code())
    }
}
