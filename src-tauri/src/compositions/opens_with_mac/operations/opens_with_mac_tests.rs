use super::*;

fn answered(ask: fn() -> LoginOpening) -> LoginOpening {
    let budget = Budget::of(OpensWithMac::DEADLINE);
    Reads::of(ask)
        .fetch(OpensWithMacInput {}, &budget)
        .expect("nothing refuses it")
}

#[test]
fn opens_with_mac_answers_as_macos_has_it_now() {
    use LoginOpening::{NotHere, Off, On, TurnedOffInSettings};
    assert_eq!(answered(|| On), On);
    assert_eq!(answered(|| Off), Off);
    assert_eq!(answered(|| TurnedOffInSettings), TurnedOffInSettings);
    assert_eq!(answered(|| NotHere), NotHere);
}
