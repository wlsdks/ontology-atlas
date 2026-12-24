use act_door::CatalogueBuilder;

use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;
mod last_work;
#[cfg(test)]
mod last_work_tests;

use last_work::LastWork;

pub(crate) fn register(catalogue: &mut CatalogueBuilder, reads: &Reads) {
    catalogue.fetch::<LastWork>(reads.clone());
}
