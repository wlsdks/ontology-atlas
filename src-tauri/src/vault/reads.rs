use folder_projects::Desk;

/// What this domain's operations read.
#[derive(Clone)]
pub(crate) struct Reads {
    /// The choices of picked folders, which grant their projects.
    pub(super) chosen: Desk,
}

impl Reads {
    pub(crate) const fn beside(chosen: Desk) -> Self {
        Self { chosen }
    }

    /// Beside no picked folder.
    #[cfg(test)]
    pub(super) fn alone() -> Self {
        Self::beside(Desk::new(folder_projects::Needs {
            home: || None,
            may_open: |_| false,
            allow: |_| {},
            allow_as_one: |_| {},
            open: |_| None,
        }))
    }
}
