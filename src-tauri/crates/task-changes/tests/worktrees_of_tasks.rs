//! Started tasks in real repositories, read as the app reads them.
#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "the tests plant files, links and programs, and run the plain git"
)]
#![expect(clippy::panic, reason = "a test fails by panicking")]

#[path = "tasks/at_place.rs"]
mod at_place;
#[path = "tasks/changes.rs"]
mod changes;
#[path = "tasks/cost.rs"]
mod cost;
#[path = "tasks/landings.rs"]
mod landings;
#[path = "tasks/shop.rs"]
mod shop;
#[path = "tasks/two_tasks.rs"]
mod two_tasks;
