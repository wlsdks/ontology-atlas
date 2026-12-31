//! Carries what is known of a few paths at an older commit on to a newer one, from one `git log` of the
//! commits between, and says where it cannot.
//!
//! `git log -- <path>` leaves out one side of a merge that kept the path as the other side had it. So
//! the newest commit that names a path is not always the one Git answers with, and a commit made after
//! the older one may still lie beside its line. [`follow`] goes the way Git goes, for all paths in one
//! pass, and answers [`End::Unknown`] for a path whose way this one log cannot settle: ask Git about
//! that path alone. It never guesses.
//!
//! It runs nothing, opens nothing and knows no other crate: the caller runs `git log` with
//! [`LOG_OPTIONS`] over `<newer> ^<older>` and hands over what it printed. The older commit need not be
//! an ancestor of the newer one. A graft, a replaced object or another cut of a shallow clone between
//! the two reads is the caller's to notice.
#![forbid(unsafe_code)]

mod followed;
mod log;

pub use followed::{Asked, End, Followed, Until, follow};
pub use log::{Change, LOG_OPTIONS, Step, steps_in};
