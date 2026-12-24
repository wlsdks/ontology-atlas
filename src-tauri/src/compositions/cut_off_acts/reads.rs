use act_door::Door;

/// What this domain's operations read.
#[derive(Clone)]
pub(crate) struct Reads {
    pub(super) door: Door,
}

impl Reads {
    pub(crate) fn through(door: Door) -> Self {
        Self { door }
    }
}
