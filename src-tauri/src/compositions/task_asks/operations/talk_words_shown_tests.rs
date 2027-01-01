use std::time::Duration;

use atlas_contract::{Budget, Fetches, Halt};
use serde_json::json;

use super::{TalkWordsShown, TalkWordsShownInput, TalkWordsShownOutput};
use crate::compositions::task_asks::tests::Desk;

fn shown(
    texts: &[&str],
    within: Duration,
) -> Result<TalkWordsShownOutput, Halt<std::convert::Infallible>> {
    let desk = Desk::asking(&[]);
    let input: TalkWordsShownInput =
        serde_json::from_value(json!({ "texts": texts })).expect("the words of a test");
    Fetches::<TalkWordsShown>::fetch(&desk.reads, input, &Budget::of(within))
}

/// The values are made up.
#[test]
fn tells_each_text_masked_and_which_are_shown_as_they_are() {
    let texts = [
        "The admin password is hunter2x.",
        "Two launch dates.",
        "TOKEN=abc123",
    ];
    let told = shown(&texts, Duration::from_secs(5)).unwrap();
    let masked = json!({ "shown": ["The admin password is ••••.", null, "TOKEN=••••"] });
    assert_eq!(serde_json::to_value(told).unwrap(), masked);
}

#[test]
fn tells_nothing_once_its_time_is_over() {
    assert!(shown(&["TOKEN=abc123"], Duration::ZERO).is_err());
}
