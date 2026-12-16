//! `find_backlinks`: who points at a node, asked before a rename, a merge or a delete.

use answer_format::collation::compare_text;
use serde::Serialize;
use vault_document::{AmbiguousReferences, Backlink, ReferrerTable, names_a_document};

use super::argument_checks::required_non_blank_text;
use super::read_vault::read_vault;
use crate::answer::ToolOutput;
use crate::arguments::Arguments;
use crate::dispatch::CallContext;
use crate::error::ToolError;

#[derive(Serialize)]
struct Backlinks<'a> {
    target: &'a str,
    /// `false` when no document has the slug, so an empty list is not read as "safe to delete";
    /// absent otherwise.
    #[serde(skip_serializing_if = "Option::is_none")]
    exists: Option<bool>,
    total: usize,
    matches: Vec<Backlink<'a>>,
}

pub fn call(context: &CallContext<'_>, arguments: &Arguments) -> Result<ToolOutput, ToolError> {
    let slug = required_non_blank_text(arguments, "slug")?;
    let read = read_vault(context)?;
    let documents = read.vault.documents();
    let names = context.vault_names(documents);
    let table = context.referrer_table().try_of(documents, || {
        Ok::<_, ToolError>(ReferrerTable::new(
            documents,
            &names,
            AmbiguousReferences::Ignore,
        ))
    })?;
    let mut matches = table
        .find_backlinks(documents, &names, &slug)
        .map_err(|error| ToolError::failed(error.to_string()))?;
    matches.sort_by(|left, right| compare_text(left.slug, right.slug));
    ToolOutput::json(&Backlinks {
        target: &slug,
        exists: (!names_a_document(documents, &names, &slug)).then_some(false),
        total: matches.len(),
        matches,
    })
}
