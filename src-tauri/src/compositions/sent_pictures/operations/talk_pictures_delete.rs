use std::path::PathBuf;

use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, lists_codes, wire,
};

use crate::compositions::sent_pictures::reads::Reads;

pub(crate) struct TalkPicturesDelete;

#[wire(input)]
pub(crate) struct TalkPicturesDeleteInput {}

/// One added between the look and the press goes too.
#[derive(PartialEq, Eq)]
pub(crate) struct TalkPicturesDeleteSeen {
    folder: PathBuf,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TalkPicturesDeleteFailure {
    /// At least one is still there.
    NotAll,
}

#[lists_codes]
impl FailureCode for TalkPicturesDeleteFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotAll => "talk-pictures-delete-not-all",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotAll => FailureClass::Changed,
        }
    }
}

impl Operation for TalkPicturesDelete {
    const NAME: &'static str = "talk_pictures_delete";
    const SUMMARY: &'static str = "Deletes every picture of a message that Atlas keeps.";
}

impl Act for TalkPicturesDelete {
    type Input = TalkPicturesDeleteInput;
    type Shown = ();
    type Did = ();
    type Failure = TalkPicturesDeleteFailure;
}

impl Performs<TalkPicturesDelete> for Reads {
    type Target = ();
    type Seen = TalkPicturesDeleteSeen;

    fn offer(
        &self,
        _: TalkPicturesDeleteInput,
        _: &Budget,
    ) -> OfferOf<TalkPicturesDelete, Self> {
        let seen = Performs::<TalkPicturesDelete>::look(self, &()).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![((), seen)],
        })
    }

    fn look(&self, (): &()) -> Result<TalkPicturesDeleteSeen, TalkPicturesDeleteFailure> {
        let pictures = self.pictures.as_ref();
        let pictures = pictures.ok_or(TalkPicturesDeleteFailure::NotAll)?;
        Ok(TalkPicturesDeleteSeen {
            folder: pictures.folder().to_path_buf(),
        })
    }

    fn recorded((): &(), _: &TalkPicturesDeleteSeen) -> Record {
        Record::default()
    }

    fn perform(
        &self,
        _: Cleared<'_, (), TalkPicturesDeleteSeen>,
    ) -> Became<(), TalkPicturesDeleteFailure> {
        let pictures = self.pictures.as_ref();
        match pictures.map_or(Ok(()), sent_pictures::SentPictures::delete_all) {
            Ok(()) => Became::Done(()),
            Err(why) => {
                log::warn!("not every picture of a message was deleted: {}", why.kind());
                Became::NotDone(TalkPicturesDeleteFailure::NotAll)
            }
        }
    }
}
