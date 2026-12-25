//! [`test_acts::Acts`] with the app's own mint.

use std::ops::Deref;

use act_door::CatalogueBuilder;
use tokio::runtime::Builder;

use super::MINT;

pub(crate) struct Acts(test_acts::Acts);

impl Acts {
    pub(crate) fn of(catalogue: CatalogueBuilder, pool: Builder) -> Self {
        Self(test_acts::Acts::of(catalogue, pool, || MINT.caller()))
    }
}

impl Deref for Acts {
    type Target = test_acts::Acts;

    fn deref(&self) -> &Self::Target {
        &self.0
    }
}
