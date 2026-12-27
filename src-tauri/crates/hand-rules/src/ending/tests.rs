use super::HowItEnded::TurnOver;
use super::*;
use crate::seen::PartSeen;

fn part(id: u32, depth: u16, role: &str, name: &str, value: Option<&str>) -> PartSeen {
    PartSeen {
        id,
        depth,
        role: role.into(),
        name: name.into(),
        value: value.map(Into::into),
        whole: true,
    }
}

fn look(parts: Vec<PartSeen>) -> LookSeen {
    LookSeen {
        parts,
        ..Default::default()
    }
}

fn shows(value: &str) -> LookSeen {
    look(vec![part(1, 1, "StaticText", "", Some(value))])
}

fn step(act: ActKind, part: &str, became: Became, what: Option<&str>) -> HandStep {
    HandStep {
        n: 1,
        act,
        part: part.into(),
        text: None,
        became,
        what: what.map(Into::into),
    }
}

fn wrote(before: usize) -> Written {
    Written {
        text: "우유".into(),
        field: 9,
        before,
    }
}

fn changed(after: &str, new: Option<&str>) -> Ending {
    Ending::Changed {
        after: after.into(),
        new: new.map(Into::into),
    }
}

#[test]
fn a_new_row_with_what_was_written_is_shown() {
    let last = look(vec![
        part(1, 0, "Window", "장보기", None),
        part(2, 1, "StaticText", "", Some("달걀")),
        part(9, 1, "TextField", "새 항목", Some("")),
        part(3, 1, "StaticText", "", Some("우유")),
    ]);
    let steps = [step(ActKind::Key, "enter", Became::Changed, None)];
    assert_eq!(
        ending(&steps, Some(&wrote(0)), Some(&last), Some(&last), TurnOver),
        Ending::Shown {
            what: "우유".into(),
            within: Some("장보기".into())
        }
    );
}

#[test]
fn an_entry_that_stood_there_before_is_no_proof() {
    let last = look(vec![
        part(1, 0, "Window", "장보기", None),
        part(3, 1, "StaticText", "", Some("우유")),
        part(4, 1, "Dialog", "저장하지 못했어요", None),
    ]);
    let new = Some("저장하지 못했어요");
    let steps = [step(ActKind::Press, "저장", Became::Changed, new)];
    assert_eq!(
        ending(&steps, Some(&wrote(1)), Some(&last), Some(&last), TurnOver),
        changed("저장", new)
    );
}

#[test]
fn a_text_still_in_its_field_is_no_proof() {
    let last = look(vec![part(9, 1, "TextField", "품목", Some("우유"))]);
    let steps = [step(ActKind::Press, "등록", Became::Nothing, None)];
    assert_eq!(
        ending(&steps, Some(&wrote(0)), Some(&last), Some(&last), TurnOver),
        Ending::NothingChanged {
            after: "등록".into()
        }
    );
}

#[test]
fn a_text_that_was_cut_off_is_no_proof() {
    let mut last = shows("우유");
    last.parts[0].whole = false;
    let steps = [step(ActKind::Press, "등록", Became::Changed, None)];
    assert_eq!(
        ending(&steps, Some(&wrote(0)), Some(&last), Some(&last), TurnOver),
        changed("등록", None)
    );
}

#[test]
fn a_late_change_takes_nothing_changed_back() {
    let (after, last) = (shows("12"), shows("13"));
    let steps = [step(ActKind::Press, "등록", Became::Nothing, None)];
    let ends = |last| ending(&steps, None, Some(&after), last, TurnOver);
    assert_eq!(ends(Some(&last)), changed("등록", None));
    assert_eq!(ends(None), Ending::CannotTell);
}

#[test]
fn a_look_that_may_be_old_or_is_not_whole_says_nothing_of_no_change() {
    let steps = [step(ActKind::Press, "등록", Became::Nothing, None)];
    let whole = shows("12");
    for part_of_it in [
        LookSeen {
            covered: true,
            ..whole.clone()
        },
        LookSeen {
            cut_short: true,
            ..whole.clone()
        },
    ] {
        let ends = ending(&steps, None, Some(&whole), Some(&part_of_it), TurnOver);
        assert_eq!(ends, Ending::CannotTell);
    }
}

#[test]
fn an_act_without_an_answer_is_never_told_as_done_or_undone() {
    let steps = [step(ActKind::Press, "보내기", Became::Sent, None)];
    let last = look(Vec::new());
    assert_eq!(
        ending(&steps, None, None, Some(&last), TurnOver),
        Ending::CannotTell
    );
    assert_eq!(
        ending(&steps, None, None, None, HowItEnded::Stopped),
        Ending::Stopped {
            sent: Some("보내기".into())
        }
    );
}

#[test]
fn a_turn_without_an_act_only_looked_and_one_cut_short_says_why() {
    assert_eq!(ending(&[], None, None, None, TurnOver), Ending::OnlyLooked);
    let steps = [step(ActKind::Press, "저장", Became::Changed, None)];
    for (how, ends) in [
        (HowItEnded::Stopped, Ending::Stopped { sent: None }),
        (HowItEnded::WaitsForFront, Ending::WaitsForFront),
        (HowItEnded::PermissionOff, Ending::PermissionOff),
    ] {
        assert_eq!(ending(&steps, None, None, None, how), ends);
    }
}
