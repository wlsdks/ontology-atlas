//! Started tasks in real repositories, read as the app reads them.
#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "the tests plant files, links and programs, and run the plain git"
)]

#[path = "tasks/changes.rs"]
mod changes;
#[path = "tasks/cost.rs"]
mod cost;
#[path = "tasks/shop.rs"]
mod shop;
#[path = "tasks/two_tasks.rs"]
mod two_tasks;
