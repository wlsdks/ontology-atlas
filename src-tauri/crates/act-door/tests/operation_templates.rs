//! The files `pnpm operation:new` writes an operation from, compiled against today's traits and
//! registered, so a template that falls behind fails before anyone uses it.

mod operation_templates {
    use crate::the_domain::TheDomain;

    act_door::operations! {
        pub register for TheDomain;
        fetch new_fetch::NewFetch;
        query new_query::NewQuery;
        cue new_cue::NewCue;
        act new_act::NewAct;
    }

    pub fn page_types() -> atlas_contract::page_types::PageTypes {
        with_listed(atlas_contract::page_types::PageTypes::new("NewOperations"))
    }
}

mod the_domain {
    #[derive(Clone)]
    pub struct TheDomain;
}

use act_door::{CatalogueBuilder, Dispatched, Failure, PageMint};
use serde_json::json;

use the_domain::TheDomain;

#[test]
fn each_template_is_an_operation_the_page_can_ask_and_refuses_an_unknown_field() {
    let mut catalogue = CatalogueBuilder::default();
    operation_templates::register(&mut catalogue, &TheDomain);
    let catalogue = catalogue.build().expect("no name twice");
    assert_eq!(
        operation_templates::page_types().names(),
        ["new_act", "new_cue", "new_fetch", "new_query"]
    );

    let caller = PageMint::take().expect("the one mint").caller();
    let ask = |name, input| catalogue.dispatch(&caller, name, &input);
    assert!(matches!(
        ask("new_fetch", json!({ "isBrief": true })),
        Ok(Dispatched::Pending(_))
    ));
    assert!(matches!(
        ask("new_query", json!({})),
        Ok(Dispatched::Answered(_))
    ));
    assert!(matches!(
        ask("new_cue", json!({})),
        Ok(Dispatched::Answered(_))
    ));
    assert!(matches!(
        ask(
            "new_act",
            json!({ "ask": "offer", "input": { "name": "hall" } })
        ),
        Ok(Dispatched::Pending(_))
    ));
    for (name, input) in [
        (
            "new_act",
            json!({ "ask": "offer", "input": { "name": "hall", "unknown": 1 } }),
        ),
        ("new_cue", json!({ "unknown": 1 })),
        ("new_fetch", json!({ "isBrief": true, "unknown": 1 })),
        ("new_query", json!({ "unknown": 1 })),
    ] {
        let refused = ask(name, input);
        assert!(matches!(refused, Err(Failure::InvalidInput(_))), "{name}");
    }
}
