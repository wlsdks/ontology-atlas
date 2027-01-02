use std::convert::Infallible;
use std::path::Path;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Text, wire};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;

use crate::compositions::sent_pictures::reads::Reads;

const LONGEST_PATH: usize = 4_096;

pub(crate) struct TalkPicture;

#[wire(input)]
pub(crate) struct TalkPictureInput {
    /// As a message names it.
    file: Text<LONGEST_PATH>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum TalkPictureOutput {
    Shown {
        media_type: String,
        /// Its bytes in Base64.
        picture: String,
    },
    /// It was let go, or was never one of these.
    Gone,
}

impl Operation for TalkPicture {
    const NAME: &'static str = "talk_picture";
    const SUMMARY: &'static str =
        "A picture that a message names, while Atlas keeps it, and no other file.";
}

impl Fetch for TalkPicture {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = TalkPictureInput;
    type Output = TalkPictureOutput;
    type Failure = Infallible;
}

impl Fetches<TalkPicture> for Reads {
    fn fetch(
        &self,
        TalkPictureInput { file }: TalkPictureInput,
        _: &Budget,
    ) -> Result<TalkPictureOutput, Halt<Infallible>> {
        let pictures = self.pictures.as_ref();
        let sent = pictures.and_then(|pictures| pictures.read(Path::new(file.as_str())));
        Ok(
            sent.map_or(TalkPictureOutput::Gone, |sent| TalkPictureOutput::Shown {
                media_type: sent.kind.media_type().to_owned(),
                picture: STANDARD.encode(&sent.bytes),
            }),
        )
    }
}
