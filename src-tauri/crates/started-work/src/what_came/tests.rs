use agent_talk::FailedBy;
use serde_json::json;

use super::*;

const REPORT: &str = "Did:\n- Fixed `src/login.ts`\nDecided:\n- None\nLeft out:\n- [[capabilities/sign-in]]\nNot checked:\n- Safari";

fn told(how: Ended, last: &str) -> Rest {
    Rest::Told {
        how,
        last: LastWords::Read(last.to_owned()),
        left_running: RunsOn::Nothing,
    }
}

fn end(last: &str, turn: u64) -> KeptEnd {
    KeptEnd::of(&told(Ended::Whole, last), turn, 5).unwrap()
}

#[test]
fn how_a_turn_ended_is_a_fact_of_its_hooks_and_not_of_its_words() {
    let failed = Ended::Failed {
        by: FailedBy::Unknown,
    };
    let stopped = |why| HowItEnded::BeforeItsEnd { why };
    let at_rest = |still_runs| HowItEnded::AtRest { still_runs };
    let behind = Rest::Told {
        how: Ended::Whole,
        last: LastWords::NotTold,
        left_running: RunsOn::MayBe,
    };
    for (rest, how) in [
        (told(Ended::Whole, REPORT), at_rest(StillRuns::Nothing)),
        (behind, at_rest(StillRuns::Maybe)),
        (
            told(Ended::Stopped, REPORT),
            stopped(WhyStopped::ByThePerson),
        ),
        (told(failed, REPORT), stopped(WhyStopped::Failed)),
        (Rest::AgentLeft, stopped(WhyStopped::AgentLeft)),
    ] {
        let end = KeptEnd::of(&rest, 1, 2).unwrap();
        assert_eq!(end.told(None).unwrap().how, how);
    }
    assert_eq!(KeptEnd::of(&told(Ended::NotTold, REPORT), 1, 2), None);
}

#[test]
fn a_report_stands_until_another_one_and_says_that_the_agent_went_on() {
    let first = end(REPORT, 1);
    let id = first.id();
    let words = end("Yes, the login.", 10);
    let later = KeptTurn::began(10, 12).ended(15, Some(&words));
    let after_words = first.followed_by(words);
    let came = after_words.told(Some(&later)).unwrap();
    assert_eq!(
        (came.id, came.since),
        (EndId(id.to_string()), Since::WentOn)
    );
    assert!(matches!(came.told, AgentTold::Report { .. }));
    let still_runs = StillRuns::Nothing;
    let last_ended = LastEnded {
        at: Moment::at_epoch_ms(15).unwrap(),
        how: HowItEnded::AtRest { still_runs },
    };
    assert_eq!(came.last_ended, Some(last_ended));

    let came = after_words.followed_by(end(REPORT, 10));
    assert_ne!(came.id(), id);
    let came = came.told(Some(&later)).unwrap();
    assert_eq!((came.since, came.settled), (Since::Nothing, Settled::Not));
    assert_eq!(came.last_ended, None);

    let came = end("One.", 1).followed_by(end("Two.", 10));
    let text = "Two.".to_owned();
    let whole = Whole::Yes;
    assert_eq!(
        came.told(None).unwrap().told,
        AgentTold::Words { text, whole }
    );
}

#[test]
fn more_heard_of_one_turn_is_the_same_end() {
    let mut first = end("One.", 1);
    first.settle(Settled::Read);
    let id = first.id();
    let same = first.clone().followed_by(end(REPORT, 1));
    assert_eq!((same.id(), same.settled), (id, KeptSettled::Read));
    assert!(same.is_report);
    let without_words = KeptEnd::of(&Rest::AgentLeft, 1, 9).unwrap();
    assert_eq!(first.clone().followed_by(without_words), first);
}

#[test]
fn what_was_put_away_never_comes_back_as_read_or_new() {
    let mut end = end("One.", 1);
    end.settle(Settled::PutAway);
    end.settle(Settled::Read);
    end.settle(Settled::Not);
    assert_eq!(end.told(None).unwrap().settled, Settled::PutAway);
}

#[test]
fn a_line_takes_the_newer_of_two_builds_and_what_was_settled_in_either() {
    let ours = end("Ours.", 1);
    let mut theirs = ours.clone();
    theirs.settle(Settled::PutAway);
    theirs.later.insert("numbered".into(), json!([1]));
    let known = |end: &KeptEnd| Some(AsKept::Known(end.clone()));
    let merged = AsKept::newer(known(&ours), known(&theirs));
    assert_eq!(merged, known(&theirs), "one end");

    let newer = end("Newer.", 10);
    assert_eq!(AsKept::newer(known(&ours), known(&newer)), known(&newer));
    assert_eq!(AsKept::newer(known(&newer), known(&ours)), known(&newer));
    assert_eq!(AsKept::newer(None, known(&ours)), known(&ours));
}

/// One Atlas was closed while the turn ran, and another still hears it.
#[test]
fn an_end_somebody_heard_stands_before_one_nobody_did() {
    let turn = KeptTurn::began(3, 7).heard_no_more();
    let not_heard = KeptEnd::not_heard(Uuid::from_u128(1), &turn);
    let heard = end("Done.", 3);
    let known = |end: &KeptEnd| Some(AsKept::Known(end.clone()));
    assert_eq!(
        AsKept::newer(known(&not_heard), known(&heard)),
        known(&heard)
    );
    assert_eq!(
        AsKept::newer(known(&heard), known(&not_heard)),
        known(&heard)
    );
    let ended = KeptTurn::began(3, 7).ended(9, Some(&heard));
    let merged = AsKept::newer(
        Some(AsKept::Known(turn)),
        Some(AsKept::Known(ended.clone())),
    );
    assert_eq!(merged, Some(AsKept::Known(ended)));
}

/// A later build may say how in a word this one does not know.
#[test]
fn an_end_in_a_form_of_a_later_build_is_kept_as_it_stands() {
    let later = json!({ "id": "x", "turn": 50, "how": "asked", "said": "?" });
    let kept: AsKept<KeptEnd> = serde_json::from_value(later.clone()).unwrap();
    assert_eq!(kept.clone().known(), None);
    let ours = Some(AsKept::Known(end("Ours.", 1)));
    assert_eq!(AsKept::newer(ours, Some(kept.clone())), Some(kept.clone()));
    assert_eq!(serde_json::to_value(kept).unwrap(), later);
}
