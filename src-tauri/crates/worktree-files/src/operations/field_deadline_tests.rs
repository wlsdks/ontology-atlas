use atlas_contract::Fetch;

/// A list the lights cut short leaves the names before it, and nothing tells the page to ask the
/// field for it.
#[test]
fn the_lights_give_git_as_long_for_a_list_as_the_field() {
    assert_eq!(
        super::work_status_field_lights::WorkStatusFieldLights::DEADLINE,
        super::work_status_field::WorkStatusField::DEADLINE
    );
}
