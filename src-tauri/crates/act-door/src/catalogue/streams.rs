use actor_kit::{Attachment, Position};
use atlas_contract::Stream;
use serde::Deserialize;
use serde::de::IgnoredAny;

use super::{CatalogueBuilder, Dispatched, caught, decode};
use crate::{Failure, Opens};

/// What a page asks of a stream. An attachment goes by the number its page gave it as it opened: the
/// id of the channel its frames come through.
#[derive(Debug)]
pub enum StreamAsk {
    /// Its transport carries each frame to the channel the page sent.
    Open(Attachment),
    /// The page has handed on every frame through this place.
    Acknowledge {
        attachment: u32,
        through: Position,
    },
    /// A part of the body marked at this place, from this byte on.
    Part {
        attachment: u32,
        at: Position,
        from: usize,
    },
    Close {
        attachment: u32,
    },
}

/// What a caller sends under the name of a stream.
#[derive(Deserialize)]
#[serde(tag = "ask", rename_all = "kebab-case", deny_unknown_fields)]
enum Asked<Input> {
    Open {
        input: Input,
        /// The transport reads it.
        #[serde(rename = "frames")]
        _frames: IgnoredAny,
    },
    Acknowledge {
        attachment: u32,
        through: u64,
    },
    Part {
        attachment: u32,
        at: u64,
        from: usize,
    },
    Close {
        attachment: u32,
    },
}

impl CatalogueBuilder {
    pub fn stream<S: Stream>(&mut self, domain: impl Opens<S> + Send + Sync + 'static) {
        self.add(
            S::NAME,
            Box::new(move |asked| {
                let ask = match decode::<Asked<S::Input>>(asked)? {
                    Asked::Open { input, .. } => {
                        StreamAsk::Open(caught(|| match domain.open(input) {
                            Ok(attached) => Ok(attached.into()),
                            Err(failure) => Err(Failure::refused(&failure)),
                        })?)
                    }
                    Asked::Acknowledge {
                        attachment,
                        through,
                    } => StreamAsk::Acknowledge {
                        attachment,
                        through: Position::at(through),
                    },
                    Asked::Part {
                        attachment,
                        at,
                        from,
                    } => StreamAsk::Part {
                        attachment,
                        at: Position::at(at),
                        from,
                    },
                    Asked::Close { attachment } => StreamAsk::Close { attachment },
                };
                Ok(Dispatched::Streaming(ask))
            }),
        );
    }
}
