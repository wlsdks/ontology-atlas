/// When a page may take the keyboard: never while it is not shown, where a password would go to it unseen.
#[derive(Debug, Default)]
pub struct KeyboardTurn {
    is_shown: bool,
    is_owed: bool,
}

impl KeyboardTurn {
    /// The person's address opened. Whether the page takes the keyboard now, else it does once it is shown.
    pub fn asks(&mut self) -> bool {
        self.is_owed = !self.is_shown;
        self.is_shown
    }

    /// Whether the page takes the keyboard as it comes into sight.
    pub fn shows(&mut self) -> bool {
        self.is_shown = true;
        std::mem::take(&mut self.is_owed)
    }

    pub fn hides(&mut self) {
        *self = Self::default();
    }
}
