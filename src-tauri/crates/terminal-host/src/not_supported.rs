#[cfg(any(test, feature = "test-hooks"))]
use std::path::Path;

use uuid::Uuid;

use crate::asks::{Answer, Answered, Ask};
use crate::{Listed, Opening, Page, Refusal, Size};

/// The terminals of a system Atlas runs none on.
#[derive(Clone, Default)]
pub struct Terminals(());

impl Terminals {
    #[cfg(any(test, feature = "test-hooks"))]
    pub fn for_account(_name: &str, _home: &Path, _shell: &Path) -> Self {
        Self::default()
    }

    pub fn open(&self, _opening: Opening) -> Result<String, Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn attach(&self, _id: &str, _page: Page) -> Result<u32, Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn size(&self, _id: &str) -> Result<Size, Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn detach(&self, _id: &str, _attach: u32) -> Result<(), Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn write(&self, _id: &str, _text: &str) -> Result<(), Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn resize(&self, _id: &str, _size: Size) -> Result<(), Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn drawn(&self, _id: &str, _bytes: usize) -> Result<(), Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn end(&self, _id: &str) -> Result<Option<usize>, Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn runs_a_program(&self, _id: &str) -> Result<Option<bool>, Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn list(&self) -> Result<Vec<Listed>, Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn asks(&self) -> Vec<(String, Ask)> {
        Vec::new()
    }

    pub fn answer(&self, _ask: Uuid, _answer: &Answer) -> Answered {
        Answered::NotWaiting
    }

    pub fn hear_usage(&self) -> Vec<String> {
        Vec::new()
    }

    pub fn clear_what_a_crash_left() {}

    pub fn detach_pages(&self) {}

    pub fn end_all(&self) -> Option<usize> {
        Some(0)
    }
}
