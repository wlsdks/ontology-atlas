//! The faked runtime's answer to the wiki page-write verdict, as the app's command gives it.
//! Registered ahead of the build; every line is answered `not-built` until it is.

use serde::Deserialize;
// Linked ahead of the build so the registries need no edit; the build replaces this line.
use wiki_pages as _;

const NOT_BUILT: &str = "not-built";

/// What a `wiki_judge_page_write` line carries.
#[derive(Debug, Deserialize)]
pub(super) struct JudgePageWriteAsked {}

pub(super) fn judge_page_write(_asked: JudgePageWriteAsked) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}
