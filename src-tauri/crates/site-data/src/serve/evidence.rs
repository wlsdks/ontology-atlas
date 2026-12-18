//! The faked runtime's answer to `open_vault/evidence.rs`, from the folder it holds. Registered
//! ahead of the build; every line is answered `not-built` until it is.

use open_folder::OpenFolder;
use serde::Deserialize;

const NOT_BUILT: &str = "not-built";

/// What a `open_vault_evidence_states` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct EvidenceStatesAsked {}

pub(super) fn evidence_states(
    _folder: &mut OpenFolder,
    _asked: EvidenceStatesAsked,
) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}

/// What a `open_vault_doc_dates` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct DocDatesAsked {}

pub(super) fn doc_dates(
    _folder: &mut OpenFolder,
    _asked: DocDatesAsked,
) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}
