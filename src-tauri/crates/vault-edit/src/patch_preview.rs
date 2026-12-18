//! The text an agent's patch of one note leaves, made by the edits that write it, for a person to
//! judge before it is allowed.

use vault_document::Document;

use crate::document_edit::{EditRefusal, replace_body};
use crate::identity::{IdentityRefusal, check_identity_patch};
use crate::key_patch::patch_frontmatter;
use crate::node_fields::{FieldPatch, NodeFields, key_changes};

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum PreviewRefusal {
    #[error("the note has no uid yet, and only its first write gives it one")]
    UidMissing,
    #[error(transparent)]
    Identity(#[from] IdentityRefusal),
    #[error(transparent)]
    Edit(#[from] EditRefusal),
}

/// `raw` after `patch` and, when given, with `body` for its body; refused where the write is, and
/// where the write would mint a uid nobody can know before it.
pub fn preview_patch(
    raw: &str,
    patch: &FieldPatch,
    body: Option<&str>,
) -> Result<String, PreviewRefusal> {
    let held = NodeFields::from_frontmatter(Document::from_text(raw).frontmatter());
    if !held.has_settled_uid() {
        return Err(PreviewRefusal::UidMissing);
    }
    check_identity_patch(&held, patch)?;
    let text = patch_frontmatter(raw, &key_changes(patch, None))?.text;
    Ok(match body {
        Some(body) => replace_body(&text, body)?,
        None => text,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::setting::Setting;

    const NOTE: &str = "---\r\nuid: 00000000-0000-4000-8000-000000000001\r\nkind: capability\r\n# a comment\r\ntitle:   Refund\r\nsummary: old\r\n---\r\n\r\nbody\r\n";

    #[test]
    fn a_patch_shows_its_own_lines_changed_and_every_other_byte_as_it_is() {
        let patch = vec![
            ("summary".to_string(), Setting::Null),
            (
                "depends_on".to_string(),
                Setting::texts(["  elements/b ", "elements/a", "elements/b", ""]),
            ),
        ];
        let after = preview_patch(NOTE, &patch, None).expect("a preview");
        assert_eq!(
            after,
            NOTE.replace(
                "summary: old\r\n",
                "depends_on: [elements/a, elements/b]\r\n"
            )
        );
        assert_eq!(preview_patch(NOTE, &Vec::new(), None).as_deref(), Ok(NOTE));
        assert_eq!(
            preview_patch(NOTE, &Vec::new(), Some("")).expect("a preview"),
            NOTE.replace("body\r\n", "")
        );
    }

    #[test]
    fn a_note_whose_identity_the_write_would_change_has_no_preview() {
        let title = vec![("title".to_string(), Setting::text("Refunds"))];
        let unsettled = "---\nkind: capability\ntitle: Refund\n---\n";
        assert_eq!(
            preview_patch(unsettled, &title, None),
            Err(PreviewRefusal::UidMissing)
        );
        let other = vec![("uid".to_string(), Setting::text("other"))];
        assert!(matches!(
            preview_patch(NOTE, &other, None),
            Err(PreviewRefusal::Identity(_))
        ));
    }
}
