use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;

pub(super) use web_pages::{WebPages, WebPagesItem, WebPagesSnapshot};

act_door::operations! {
    pub(crate) register for Reads;
    stream web_pages::WebPages;
}
