//! The Wiki that work writes: for each part of the open folder's code the commits whose lines still stand, with
//! what they said. `standing-reasons` reads the repository, and this joins it to the map. Nothing is kept but
//! the last answers in memory, each for one commit.

pub(crate) mod operations;
pub(crate) mod reads;
mod row;
mod told;
