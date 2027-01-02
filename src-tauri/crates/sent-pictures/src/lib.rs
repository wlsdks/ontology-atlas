//! The pictures a person pasted into a message box. An agent reads a picture only from a file, so each lies in one
//! folder that this account alone can open, and a conversation shows it from there after Atlas was closed.

mod kind;
mod shelf;

pub use kind::PictureKind;
pub use shelf::{
    Held, KeptPicture, LARGEST_PICTURE, Limits, MOST_BYTES, MOST_DAYS, SentPicture, SentPictures,
};
