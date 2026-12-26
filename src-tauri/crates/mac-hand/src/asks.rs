use crate::state::HandAsk;

/// The questions that wait for the person.
#[derive(Debug, Default)]
pub(crate) struct Asks(Vec<HandAsk>);

impl Asks {
    pub(crate) fn open(&self) -> Vec<HandAsk> {
        self.0.clone()
    }

    pub(crate) fn find(&self, id: &str) -> Option<&HandAsk> {
        self.0.iter().find(|ask| ask.id.as_str() == id)
    }
}
