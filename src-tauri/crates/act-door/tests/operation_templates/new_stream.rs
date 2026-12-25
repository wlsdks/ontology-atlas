use std::convert::Infallible;

use act_door::{Attached, Opens, StreamOwner};
use atlas_contract::{Operation, Stream, wire};

use crate::the_domain::TheDomain;

pub(crate) struct NewStream;

#[wire(input)]
pub(crate) struct NewStreamInput {}

#[wire(output)]
#[derive(Clone, Default)]
pub(crate) struct NewStreamSnapshot {
    lines: Vec<String>,
}

#[wire(output)]
pub(crate) struct NewStreamItem {
    line: String,
}

impl Operation for NewStream {
    const NAME: &'static str = "new_stream";
    const SUMMARY: &'static str = "What it answers.";
}

impl Stream for NewStream {
    const NEVER_WAITS: &'static str = "say why it never waits";
    type Input = NewStreamInput;
    type Snapshot = NewStreamSnapshot;
    type Item = NewStreamItem;
    type Failure = Infallible;

    fn fold(present: &mut NewStreamSnapshot, item: NewStreamItem) {
        present.lines.push(item.line);
    }
}

impl Opens<NewStream> for TheDomain {
    fn open(&self, _: NewStreamInput) -> Result<Attached<NewStream>, Infallible> {
        // The domain keeps the owner and publishes each item to it. One dropped ends its stream.
        Ok(StreamOwner::new(NewStreamSnapshot::default()).attach())
    }
}
