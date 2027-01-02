use sent_pictures::SentPictures;

/// What this domain's operations read. Without pictures where the app has no folder of its own to keep one in.
#[derive(Clone, Debug)]
pub(crate) struct Reads {
    pub(super) pictures: Option<SentPictures>,
}

impl Reads {
    pub(crate) const fn of(pictures: Option<SentPictures>) -> Self {
        Self { pictures }
    }

    /// Lets go of what is old or too much, as Atlas starts.
    pub(crate) fn tidy(&self) {
        if let Some(pictures) = &self.pictures {
            pictures.tidy();
        }
    }
}
