//! What every input of the app's catalogue refuses, asked of the built catalogue itself.

use std::sync::Arc;

use act_door::{Catalogue, CatalogueBuilder, Failure};
use serde_json::json;

use crate::transports::page::tests::MINT;

/// No input has a field of this name.
const NO_FIELD: &str = "noInputHasThisField";

/// Why an operation's input is wrong, if it is: it takes a field nobody declared, or one that says
/// who is calling.
fn offences(catalogue: &Catalogue) -> Vec<String> {
    let caller = Arc::clone(&MINT).caller();
    // An input is decoded before anything is read, and one that knows its fields refuses the first
    // it does not know.
    let refuses = |name: &str, field: &str| {
        let refusal = catalogue.dispatch(&caller, name, &json!({ field: 1 }));
        matches!(refusal, Err(Failure::InvalidInput(error)) if error.to_string().starts_with(&format!("unknown field `{field}`")))
    };
    let mut names: Vec<_> = catalogue.names().collect();
    names.sort_unstable();
    names
        .into_iter()
        .filter_map(|name| {
            if !refuses(name, NO_FIELD) {
                Some(format!(
                    "[T6] the input of `{name}` takes a field it does not know: add \
                     `deny_unknown_fields` to its `#[serde(…)]`"
                ))
            } else if !refuses(name, "caller") {
                Some(format!(
                    "[I3] the input of `{name}` has a field `caller`: the transport says who is \
                     calling"
                ))
            } else {
                None
            }
        })
        .collect()
}

#[test]
fn every_input_refuses_a_field_it_does_not_know_and_a_caller() {
    let app = tauri::test::mock_app();
    let mut catalogue = CatalogueBuilder::default();
    crate::register_operations(app.handle(), &mut catalogue);
    let catalogue = catalogue.build().expect("no name twice");
    assert!(catalogue.names().next().is_some(), "no operation read");
    let offences = offences(&catalogue);
    assert!(offences.is_empty(), "{}", offences.join("\n"));
}

mod planted {
    use std::convert::Infallible;

    use atlas_contract::{Answers, Operation, Query};
    use serde::Deserialize;

    use super::*;

    struct Shelf;

    macro_rules! shelf_query {
        ($operation:ident, $name:literal, $input:ident) => {
            struct $operation;

            impl Operation for $operation {
                const NAME: &'static str = $name;
                const SUMMARY: &'static str = "What stands there.";
            }

            impl Query for $operation {
                type Input = $input;
                type Output = ();
                type Failure = Infallible;
            }

            impl Answers<$operation> for Shelf {
                fn answer(&self, _: $input) -> Result<(), Infallible> {
                    Ok(())
                }
            }
        };
    }

    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Closed {}

    #[derive(Deserialize)]
    struct Open {}

    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct SaysWhoCalls {
        #[serde(rename = "caller")]
        _caller: Option<u32>,
    }

    shelf_query!(ClosedShelf, "closed_shelf", Closed);
    shelf_query!(OpenShelf, "open_shelf", Open);
    shelf_query!(CalledShelf, "called_shelf", SaysWhoCalls);

    #[test]
    fn an_open_input_and_one_with_a_caller_are_named_and_a_closed_one_is_not() {
        let mut catalogue = CatalogueBuilder::default();
        catalogue.query::<ClosedShelf>(Shelf);
        catalogue.query::<OpenShelf>(Shelf);
        catalogue.query::<CalledShelf>(Shelf);
        let offences = offences(&catalogue.build().expect("no name twice"));
        let [called, open] = offences.as_slice() else {
            panic!("two of the three inputs are wrong: {offences:#?}");
        };
        assert!(
            called.starts_with("[I3] the input of `called_shelf`"),
            "{called}"
        );
        assert!(open.starts_with("[T6] the input of `open_shelf`"), "{open}");
    }
}
