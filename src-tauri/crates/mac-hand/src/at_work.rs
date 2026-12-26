use crate::state::{HandAtWork, StepBecame};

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

/// The part of the last act, if it went out and has no answer yet.
pub(crate) fn on_its_way(work: &HandAtWork) -> Option<String> {
    let last = work.steps.last()?;
    (last.became == StepBecame::Sent).then(|| last.part.clone())
}

#[cfg(test)]
pub(crate) fn only(work: HandAtWork) -> AtWork {
    AtWork(vec![work])
}
