//! Whether the person lets Atlas read what this computer spends, known with no page open.

use std::path::Path;

use confined_files::{KeptChoice, ReadChoice};

#[derive(Debug)]
pub struct LoadChoice(KeptChoice);

impl LoadChoice {
    pub fn inside(app_data: &Path) -> Self {
        Self(KeptChoice::inside(app_data, ReadChoice::Load))
    }

    /// `false` too where no page ever said it: then nothing is read before one does.
    pub fn is_yes(&self) -> bool {
        self.0.kept() == Some(true)
    }

    /// Keeps what the page said last.
    pub fn follow(&self, on: bool) {
        self.0.follow(|| on);
    }
}
