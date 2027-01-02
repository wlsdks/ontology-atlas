use std::io;
use std::path::PathBuf;

use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use sent_pictures::LARGEST_PICTURE;

use crate::compositions::sent_pictures::reads::Reads;

/// Base64 writes three bytes as four letters.
const LONGEST_PICTURE: usize = LARGEST_PICTURE.div_ceil(3) * 4;

pub(crate) struct TalkPictureKeep;

#[wire(input)]
pub(crate) struct TalkPictureKeepInput {
    /// Its bytes in Base64.
    picture: Text<LONGEST_PICTURE>,
}

pub(crate) struct TalkPictureKeepTarget {
    picture: Vec<u8>,
}

#[derive(PartialEq, Eq)]
pub(crate) struct TalkPictureKeepSeen {
    folder: PathBuf,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TalkPictureKept {
    file: String,
    /// No other one has it while Atlas runs.
    number: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TalkPictureKeepFailure {
    /// A PNG, a JPEG, a GIF and a WebP are.
    NoPicture,
    /// The folder took none, or there is no place for one.
    NotKept,
}

#[lists_codes]
impl FailureCode for TalkPictureKeepFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NoPicture => "talk-picture-keep-no-picture",
            Self::NotKept => "talk-picture-keep-not-kept",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NoPicture | Self::NotKept => FailureClass::Changed,
        }
    }
}

impl Operation for TalkPictureKeep {
    const NAME: &'static str = "talk_picture_keep";
    const SUMMARY: &'static str = "Keeps a pasted picture in a private folder of the app, for an agent to read and the conversation to show again.";
}

impl Act for TalkPictureKeep {
    type Input = TalkPictureKeepInput;
    type Shown = ();
    type Did = TalkPictureKept;
    type Failure = TalkPictureKeepFailure;
}

impl Performs<TalkPictureKeep> for Reads {
    type Target = TalkPictureKeepTarget;
    type Seen = TalkPictureKeepSeen;

    fn offer(
        &self,
        TalkPictureKeepInput { picture }: TalkPictureKeepInput,
        _: &Budget,
    ) -> OfferOf<TalkPictureKeep, Self> {
        let picture = STANDARD
            .decode(picture.as_str())
            .map_err(|_| Halt::Refused(TalkPictureKeepFailure::NoPicture))?;
        let target = TalkPictureKeepTarget { picture };
        let seen = Performs::<TalkPictureKeep>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(
        &self,
        _: &TalkPictureKeepTarget,
    ) -> Result<TalkPictureKeepSeen, TalkPictureKeepFailure> {
        let pictures = self.pictures.as_ref();
        let pictures = pictures.ok_or(TalkPictureKeepFailure::NotKept)?;
        Ok(TalkPictureKeepSeen {
            folder: pictures.folder().to_path_buf(),
        })
    }

    fn recorded(target: &TalkPictureKeepTarget, _: &TalkPictureKeepSeen) -> Record {
        let size = u64::try_from(target.picture.len()).unwrap_or(u64::MAX);
        Record::default().number("bytes", size)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, TalkPictureKeepTarget, TalkPictureKeepSeen>,
    ) -> Became<TalkPictureKept, TalkPictureKeepFailure> {
        let Some(pictures) = &self.pictures else {
            return Became::NotDone(TalkPictureKeepFailure::NotKept);
        };
        match pictures.keep(&cleared.target().picture) {
            Ok(kept) => Became::Done(TalkPictureKept {
                file: kept.file.to_string_lossy().into_owned(),
                number: kept.number,
            }),
            Err(why) => Became::NotDone(match why.kind() {
                io::ErrorKind::InvalidData | io::ErrorKind::FileTooLarge => {
                    TalkPictureKeepFailure::NoPicture
                }
                _ => TalkPictureKeepFailure::NotKept,
            }),
        }
    }
}
