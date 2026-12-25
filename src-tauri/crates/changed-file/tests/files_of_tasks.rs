//! Files of a started task in a real repository, read as the app reads them.
#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "the tests plant files, links and programs, and run the plain git"
)]
#![expect(
    clippy::indexing_slicing,
    clippy::panic,
    clippy::unwrap_used,
    reason = "a test fails by panicking"
)]

#[path = "files/hostile.rs"]
mod hostile;
#[path = "files/limits.rs"]
mod limits;
#[path = "files/shapes.rs"]
mod shapes;
#[path = "files/shop.rs"]
mod shop;
#[cfg(unix)]
#[path = "files/swaps.rs"]
mod swaps;
