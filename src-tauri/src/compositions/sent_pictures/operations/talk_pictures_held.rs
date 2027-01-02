use std::time::Duration;

use atlas_contract::{
    Budget, ByteSize, Count, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation,
    lists_codes, wire,
};

use crate::compositions::sent_pictures::reads::Reads;

pub(crate) struct TalkPicturesHeld;

#[wire(input)]
pub(crate) struct TalkPicturesHeldInput {}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct TalkPicturesHeldOutput {
    pictures: Count,
    size_bytes: ByteSize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TalkPicturesHeldFailure {
    Unread,
}

#[lists_codes]
impl FailureCode for TalkPicturesHeldFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Unread => "talk-pictures-held-unread",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Unread => FailureClass::Changed,
        }
    }
}

impl Operation for TalkPicturesHeld {
    const NAME: &'static str = "talk_pictures_held";
    const SUMMARY: &'static str =
        "How many pictures of messages Atlas keeps on this computer, and their size.";
}

impl Fetch for TalkPicturesHeld {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = TalkPicturesHeldInput;
    type Output = TalkPicturesHeldOutput;
    type Failure = TalkPicturesHeldFailure;
}

impl Fetches<TalkPicturesHeld> for Reads {
    fn fetch(
        &self,
        _: TalkPicturesHeldInput,
        _: &Budget,
    ) -> Result<TalkPicturesHeldOutput, Halt<TalkPicturesHeldFailure>> {
        let held = match &self.pictures {
            Some(pictures) => pictures.held(),
            None => Ok(sent_pictures::Held::default()),
        };
        let held = held.map_err(|_| Halt::Refused(TalkPicturesHeldFailure::Unread))?;
        Ok(TalkPicturesHeldOutput {
            pictures: Count::of(held.pictures),
            size_bytes: ByteSize::of(held.bytes),
        })
    }
}
