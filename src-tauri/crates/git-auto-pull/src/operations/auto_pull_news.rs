use std::convert::Infallible;

use act_door::{Attached, Opens};
use atlas_contract::{Operation, Stream, wire};

use crate::AutoPull;
use crate::state::AutoPullNewsNow;

pub(crate) struct AutoPullNews;

#[wire(input)]
pub(crate) struct AutoPullNewsInput {}

impl Operation for AutoPullNews {
    const NAME: &'static str = "auto_pull_news";
    const SUMMARY: &'static str = "That the state of Auto-pull changed somewhere, and in which repositories it needs the person.";
}

impl Stream for AutoPullNews {
    const NEVER_WAITS: &'static str = "it attaches to the one state in memory";
    type Input = AutoPullNewsInput;
    type Snapshot = AutoPullNewsNow;
    type Item = AutoPullNewsNow;
    type Failure = Infallible;

    fn fold(present: &mut AutoPullNewsNow, item: AutoPullNewsNow) {
        *present = item;
    }
}

impl Opens<AutoPullNews> for AutoPull {
    fn open(&self, _: AutoPullNewsInput) -> Result<Attached<AutoPullNews>, Infallible> {
        Ok(self.0.news.attach())
    }
}
