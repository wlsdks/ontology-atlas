use crate::{Listed, Opening, Page, Refusal, Size};

/// The terminals of a system Atlas runs none on.
#[derive(Clone, Default)]
pub struct Terminals(());

impl Terminals {
    pub fn open(&self, _opening: Opening) -> Result<String, Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn attach(&self, _id: &str, _page: Page) -> Result<u32, Refusal> {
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

    pub fn end(&self, _id: &str) -> Result<usize, Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn list(&self) -> Result<Vec<Listed>, Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn detach_pages(&self) {}

    pub fn end_all(&self) -> usize {
        0
    }
}
