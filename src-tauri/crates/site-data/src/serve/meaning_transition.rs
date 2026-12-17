//! The faked runtime's answer to the meaning-transition record, as the app's command gives it.
//! Registered ahead of the build; every line is answered `not-built` until it is.

use serde::Deserialize;

const NOT_BUILT: &str = "not-built";

/// What a `meaning_transition_prepare` line carries.
#[derive(Debug, Deserialize)]
pub(super) struct PrepareAsked {}

pub(super) fn prepare(_asked: PrepareAsked) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}

/// What a `meaning_transition_verify` line carries.
#[derive(Debug, Deserialize)]
pub(super) struct VerifyAsked {}

pub(super) fn verify(_asked: VerifyAsked) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}

/// What a `meaning_transition_parse` line carries.
#[derive(Debug, Deserialize)]
pub(super) struct ParseAsked {}

pub(super) fn parse(_asked: ParseAsked) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}
