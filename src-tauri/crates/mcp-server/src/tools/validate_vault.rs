//! `validate_vault`: every finding about the vault, whether its summaries and the code it cites are
//! still current, and which cited paths no longer exist, in pages. Read-only. The report itself is
//! built in `vault_validation_report`.

use vault_validation::{PageRequest, page_validation};

use super::argument_checks::{
    optional_non_blank_text, optional_non_negative_integer, optional_positive_integer,
};
use super::read_vault::{ReadVault, read_vault};
use super::vault_validation_report::{VaultReport, build_report};
use crate::answer::ToolOutput;
use crate::arguments::Arguments;
use crate::dispatch::CallContext;
use crate::error::{ErrorCode, ToolError};

const MAXIMUM_LIMIT: usize = 500;

fn read_and_check(
    context: &CallContext<'_>,
    repo_root: Option<&str>,
) -> Result<(ReadVault, VaultReport), ToolError> {
    let read = read_vault(context)?;
    let report = build_report(context, &read.root, read.vault.documents(), repo_root)?;
    Ok((read, report))
}

pub fn call(context: &CallContext<'_>, arguments: &Arguments) -> Result<ToolOutput, ToolError> {
    let offset = optional_non_negative_integer(arguments, "offset", None)?;
    let unplaced_offset = optional_non_negative_integer(arguments, "unplacedOffset", None)?;
    let limit = optional_positive_integer(arguments, "limit", Some(MAXIMUM_LIMIT))?;
    let repo_root = optional_non_blank_text(arguments, "repoRoot")?;

    // A note that somebody saves meanwhile is read as it is then, once more and no longer.
    let (read, report) = match read_and_check(context, repo_root.as_deref()) {
        Err(error) if error.code() == ErrorCode::VaultConflict => {
            read_and_check(context, repo_root.as_deref())
        }
        answered => answered,
    }?;
    let page = page_validation(
        &report.frame,
        &report.list,
        &PageRequest::asked(
            offset.unwrap_or(0),
            unplaced_offset.unwrap_or(0),
            limit,
            repo_root.as_deref(),
        )
        .with_vault_walk(vault_document::vault_walk(read.vault.walk_notice())),
    );
    ToolOutput::json(&page)
}
