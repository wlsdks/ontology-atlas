use std::sync::LazyLock;

use act_door::PageMint;

/// The process has one page mint, so every test here shares it.
pub(super) static MINT: LazyLock<PageMint> =
    LazyLock::new(|| PageMint::take().expect("no test of this crate installs the app's handler"));
