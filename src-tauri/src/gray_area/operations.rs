use act_door::CatalogueBuilder;

use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;
mod gray_area_change;
#[cfg(test)]
mod gray_area_change_tests;

use gray_area_change::GrayAreaChange;

pub(crate) fn register(catalogue: &mut CatalogueBuilder, reads: &Reads) {
    catalogue.fetch::<GrayAreaChange>(reads.clone());
}
