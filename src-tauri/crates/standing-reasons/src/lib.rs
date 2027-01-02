//! Why a part of the code is as it is: what the commits said whose lines still stand in it. A reason leaves by
//! itself once its lines are replaced, so nothing here is kept or brought up to date.

#![forbid(unsafe_code)]

mod at;
mod moves;
mod recent;
mod said;
mod standing;

pub use at::At;
pub use moves::{FilesNow, Moves};
pub use recent::{RecentReason, left_of, reasons_saying, recent_reasons};
pub use said::{Purpose, Said};
pub use standing::{
    Change, Left, LinesIn, MOST_FILES, Part, Standing, folder_of, folders_of_code, standing_at,
};
