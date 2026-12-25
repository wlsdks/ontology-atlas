//! What one call adds to every later audit line of its turn.

use super::scope::{ScopeCount, TOOL_TARGET_MAX_BYTES};

#[test]
fn a_long_target_is_kept_to_its_first_kibibyte_on_a_character_boundary() {
    let mut count = ScopeCount::default();
    let long = format!("a{}", "가".repeat(2_000));
    count.note_call("read_source", &long, &[], 0);
    count.note_call("read_wiki", "wiki/short", &[], 0);
    let scope = count.for_body("");
    let kept = &scope.tools[0].target;
    assert!(kept.len() <= TOOL_TARGET_MAX_BYTES && kept.len() > TOOL_TARGET_MAX_BYTES - 3);
    assert!(long.starts_with(kept.as_str()));
    assert_eq!(scope.tools[1].target, "wiki/short");
}
