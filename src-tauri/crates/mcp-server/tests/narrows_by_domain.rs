//! `list_concepts` narrowed to a domain, or to anything that leaves a concept out: a domain is read in
//! every form that names it, and a concept left out is not told as one the vault does not have.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests plant a vault's files, start the program, and read answers by key"
)]

mod support;

use serde_json::{Value, json};
use support::vault::Vault;

const PAYMENT: &str = "---\nuid: 11111111-1111-4111-8111-111111111111\nkind: domain\ntitle: Payment\n---\n\nPayment.\n";
const INVOICE: &str = "---\nuid: 22222222-2222-4222-8222-222222222222\nkind: element\ntitle: Invoice export\ndomain: domains/payment\n---\n\nWrites a file.\n";
const REFUND: &str = "---\nuid: 33333333-3333-4333-8333-333333333333\nkind: capability\ntitle: Refund\ndomain: payment\n---\n\nGives money back.\n";

fn listed(arguments: &Value) -> Value {
    let mut vault = Vault::start(
        &[
            ("domains/payment.md", PAYMENT),
            ("elements/invoice.md", INVOICE),
            ("capabilities/refund.md", REFUND),
        ],
        &[],
    );
    let answer = vault.call("list_concepts", arguments);
    assert!(!answer.is_error, "{answer:?}");
    answer.body
}

#[test]
fn a_domain_is_read_in_every_form_that_names_it() {
    for arguments in [
        json!({"domain": "payment"}),
        json!({"domain": "domains/payment"}),
        json!({"filter": "domain=payment"}),
    ] {
        assert_eq!(listed(&arguments)["total"], 2, "{arguments}");
    }
    assert_eq!(listed(&json!({"domain": "billing"}))["total"], 0);
    let reason = listed(&json!({"filter": "domain=billing"}))["growthHint"]["reason"].to_string();
    assert!(reason.contains("billing"), "{reason}");
}

#[test]
fn a_concept_the_narrowing_left_out_is_not_offered_as_a_new_one() {
    let hint = &listed(&json!({"mentions": "Invoice export", "kind": "capability"}))["growthHint"];
    assert_eq!(hint["exampleCall"]["tool"], "get_concepts", "{hint}");
    assert_eq!(
        hint["exampleCall"]["args"]["slugs"],
        json!(["elements/invoice"])
    );
    let unknown = &listed(&json!({"mentions": "Warehouse robots"}))["growthHint"];
    assert_eq!(unknown["exampleCall"]["tool"], "add_concepts", "{unknown}");
}
