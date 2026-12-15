//! `inspect_architecture`: the source's imports measured against one architecture profile of the
//! vault, answered as a brief an agent plans a change from. Read-only.

use std::path::Path;

use project_source::{SourceKind, inspect_project_source};
use source_scan::{
    ArchitectureProfile, GitSourceState, ImportScanOptions, MeasuredStamp, ProfileDocument,
    build_architecture_brief, find_architecture_profiles, read_git_source_state,
};

use super::argument_checks::{optional_non_blank_text, optional_positive_integer};
use super::import_scan_target::ScanTarget;
use super::read_vault::read_vault;
use crate::answer::ToolOutput;
use crate::arguments::Arguments;
use crate::dispatch::CallContext;
use crate::error::ToolError;
use crate::surface::Surface;

const MAX_FILES_MAX: f64 = 50_000.0;

#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "the number was checked to be a whole number between one and its maximum"
)]
fn count(number: f64) -> usize {
    number as usize
}

/// The profile `profile_slug` names, or the only one the vault holds. Refuses with a repair hint
/// when there is none, the name is unknown, or several exist and none was named.
fn select_profile<'a>(
    profiles: &'a [ArchitectureProfile],
    profile_slug: Option<&str>,
) -> Result<&'a ArchitectureProfile, ToolError> {
    let slugs = || {
        profiles
            .iter()
            .map(|profile| profile.slug.clone())
            .collect()
    };
    match (profiles, profile_slug) {
        ([], _) => Err(ToolError::profile_missing(
            "No architecture-profile/v1 document exists in the active vault. Add a reviewed Markdown profile under architecture/ before inspecting source conformance.",
        )),
        (_, Some(wanted)) => profiles
            .iter()
            .find(|profile| profile.slug == wanted)
            .ok_or_else(|| ToolError::profile_not_found(wanted, slugs())),
        ([only], None) => Ok(only),
        (_, None) => Err(ToolError::profile_required(slugs())),
    }
}

/// When and by what the measurement was made, and the source it saw: the commit of a repository,
/// or for a folder git does not answer for, the fingerprint of the probe the app also runs. A
/// folder the probe cannot read gets no stamp: an absent stamp is honest, a guessed one is not.
fn measured_stamp(root: &Path) -> Result<Option<MeasuredStamp>, ToolError> {
    let at = answer_format::iso_time::to_iso_string(crate::audit::now_ms());
    let version = &Surface::embedded().server_version;
    if let Some(state) = read_git_source_state(root)? {
        return Ok(Some(MeasuredStamp::of_git(at, version, &state)));
    }
    let Ok(probe) = inspect_project_source(root, None) else {
        return Ok(None);
    };
    Ok(Some(match (probe.kind, probe.dirty) {
        (SourceKind::Git, Some(dirty)) => MeasuredStamp::of_git(
            at,
            version,
            &GitSourceState {
                revision: probe.revision,
                dirty,
            },
        ),
        _ => MeasuredStamp::of_folder(at, version, probe.fingerprint),
    }))
}

pub fn call(context: &CallContext<'_>, arguments: &Arguments) -> Result<ToolOutput, ToolError> {
    let root_path = optional_non_blank_text(arguments, "rootPath")?;
    let profile_slug = optional_non_blank_text(arguments, "profileSlug")?;
    let max_files =
        optional_positive_integer(arguments, "maxFiles", Some(MAX_FILES_MAX))?.map(count);
    let target = ScanTarget::allow(context, root_path.as_deref())?;

    let read = read_vault(context)?;
    let documents: Vec<ProfileDocument<'_>> = read
        .vault
        .documents()
        .iter()
        .map(|document| ProfileDocument {
            slug: document.slug(),
            frontmatter: document.frontmatter(),
        })
        .collect();
    let profiles = find_architecture_profiles(&documents)?;
    let profile = select_profile(&profiles, profile_slug.as_deref())?;

    // The script server reads the profiles before it scans, so a vault without one is named before
    // a root that is not a folder.
    let target = target.require_folder()?;
    let scan = target.scan(&ImportScanOptions {
        max_files,
        ..ImportScanOptions::default()
    })?;
    let measured = measured_stamp(Path::new(&target.label))?;
    ToolOutput::json(&build_architecture_brief(profile, &scan, measured))
}
