use crate::state::HandAtWork;

/// Which conversation works in which app now.
#[derive(Debug, Default)]
pub(crate) struct AtWork(Vec<HandAtWork>);

impl AtWork {
    pub(crate) fn now(&self) -> Vec<HandAtWork> {
        self.0.clone()
    }

    pub(crate) fn of(&self, conversation: &str) -> Option<&HandAtWork> {
        let mut all = self.0.iter();
        all.find(|one| one.conversation.as_str() == conversation)
    }
}
