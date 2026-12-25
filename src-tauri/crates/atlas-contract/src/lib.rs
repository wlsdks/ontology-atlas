// What `#[wire(…)]` writes names this crate, so a type of this crate can be of the wire too.
extern crate self as atlas_contract;

mod budget;
pub mod coded_error;
mod failure;
mod operation;
#[cfg(feature = "typescript")]
pub mod page_types;
mod reading;
mod subject;
mod wire;
#[cfg(doctest)]
mod wrong_acts;
#[cfg(doctest)]
mod wrong_additions;
#[cfg(doctest)]
mod wrong_shapes;

pub use budget::{Budget, Halt, Late};
pub use failure::{DoorCode, FailureClass, FailureCode, OperationFailure, Retry};
pub use operation::{Act, Answers, Cue, Fetch, Fetches, Gives, Operation, Query, Stream};
pub use reading::{Reading, Why};
pub use subject::Subject;
pub use wire::{
    ByteSize, Count, Definite, Fraction, List, Millis, Moment, OtherFields, Text, WireInput,
    WireOutput,
};
pub use wire_shape::{lists_codes, wire};

/// The page's type of a type that says by hand what it is on the wire. A build that writes no
/// TypeScript derives nothing.
#[cfg(feature = "typescript")]
pub use ts_rs::TS as PageType;
#[cfg(not(feature = "typescript"))]
pub use wire_shape::NoPageType as PageType;

/// What `#[wire(…)]` writes names its crates through here, so a crate with a type of the wire depends
/// on this one alone.
#[doc(hidden)]
pub mod for_the_macro {
    pub use super::failure::codes_of_the_held;
    pub use serde::{self, Deserialize, Serialize};
    #[cfg(feature = "typescript")]
    pub use ts_rs;
}
