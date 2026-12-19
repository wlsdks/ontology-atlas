//! Which identities a merge may fold into the survivor.

use vault_document::Document;
use vault_edit::{IdentityRefusal, NodeFields, merge_identity_history};

const OLD: &str = "22222222-2222-4222-8222-222222222222";
const SURVIVOR: &str = "33333333-3333-4333-8333-333333333333";
const EARLIER: &str = "44444444-4444-4444-8444-444444444444";

fn node(uid: &str, merged: &[&str]) -> NodeFields {
    let merged = merged.join(", ");
    let text = format!("---\nuid: {uid}\nmerged_uids: [{merged}]\n---\n\nBody.\n");
    NodeFields::from_frontmatter(Document::from_bytes(text.into_bytes()).frontmatter())
}

#[test]
fn a_merge_whose_survivor_already_records_the_whole_node_is_finished_with_nothing_doubled() {
    let history =
        merge_identity_history(&node(OLD, &[EARLIER]), &node(SURVIVOR, &[OLD, EARLIER])).unwrap();
    assert_eq!(history.survivor_uid, SURVIVOR);
    assert_eq!(history.merged_uids, [OLD, EARLIER]);
}

#[test]
fn two_nodes_that_share_an_identity_are_still_refused() {
    for (from, into) in [
        (node(OLD, &[EARLIER]), node(SURVIVOR, &[EARLIER])),
        (node(OLD, &[EARLIER]), node(SURVIVOR, &[OLD])),
        (node(OLD, &[]), node(OLD, &[])),
        (node(OLD, &[SURVIVOR]), node(SURVIVOR, &[OLD])),
    ] {
        assert!(matches!(
            merge_identity_history(&from, &into),
            Err(IdentityRefusal::MergeCollision(_))
        ));
    }
}
