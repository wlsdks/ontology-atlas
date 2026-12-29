use crate::AutoPull;

#[cfg(test)]
mod generated_types_tests;

pub(crate) use auto_pull_news::AutoPullNews;
#[cfg(test)]
pub(crate) use auto_pull_set::AutoPullSet;
pub(crate) use main_forward::{MainForward, MainForwardInput};

act_door::operations! {
    pub register for AutoPull;
    cue auto_pull_ask::AutoPullAsk;
    cue auto_pull_look::AutoPullLook;
    stream auto_pull_news::AutoPullNews;
    fetch auto_pull_read::AutoPullRead;
    cue auto_pull_seen::AutoPullSeen;
    act auto_pull_set::AutoPullSet;
    act main_forward::MainForward;
}
