//! The files `pnpm operation:new` writes an operation from, compiled against today's traits and
//! registered, so a template that falls behind fails before anyone uses it.

#[path = "operation_templates/new_fetch.rs"]
mod new_fetch;
#[path = "operation_templates/new_query.rs"]
mod new_query;

mod the_domain {
    pub struct TheDomain;
}

use act_door::{CatalogueBuilder, Dispatched, Failure, PageMint};
use atlas_contract::page_types::PageTypes;
use serde_json::json;

use new_fetch::NewFetch;
use new_query::NewQuery;
use the_domain::TheDomain;

#[test]
fn each_template_is_an_operation_the_page_can_ask_and_refuses_an_unknown_field() {
    let mut catalogue = CatalogueBuilder::default();
    catalogue.fetch::<NewFetch>(TheDomain);
    catalogue.query::<NewQuery>(TheDomain);
    let catalogue = catalogue.build().expect("no name twice");
    let page = PageTypes::new("NewOperations")
        .fetch::<NewFetch>()
        .query::<NewQuery>();
    assert_eq!(page.names(), ["new_fetch", "new_query"]);

    let caller = PageMint::take().expect("the one mint").caller();
    let ask = |name, input| catalogue.dispatch(&caller, name, &input);
    assert!(matches!(
        ask("new_fetch", json!({ "repositoryPath": "/shop" })),
        Ok(Dispatched::Pending(_))
    ));
    assert!(matches!(
        ask("new_query", json!({})),
        Ok(Dispatched::Answered(_))
    ));
    for (name, input) in [
        (
            "new_fetch",
            json!({ "repositoryPath": "/shop", "unknown": 1 }),
        ),
        ("new_query", json!({ "unknown": 1 })),
    ] {
        let refused = ask(name, input);
        assert!(matches!(refused, Err(Failure::InvalidInput(_))), "{name}");
    }
}
