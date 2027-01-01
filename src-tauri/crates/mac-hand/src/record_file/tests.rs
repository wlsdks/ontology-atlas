use std::fs;

use hand_rules::ending::{ActKind, Became};
use serde_json::json;
use tempfile::TempDir;

use super::*;
use crate::planted::{installed, turn};

const NOW: i64 = 1_800_000_000_000;

fn began(at_ms: i64) -> Began {
    let app = installed("com.apple.reminders", "미리 알림");
    Began {
        conversation: turn(1, turn_door::AskedBy::Person).of,
        app: app.copy,
        name: app.name,
        at_ms,
    }
}

fn step(n: u32, became: Became) -> HandStep {
    HandStep {
        n,
        act: ActKind::Press,
        part: "등록".into(),
        text: None,
        became,
        what: None,
    }
}

fn opened(folder: &TempDir, now_ms: i64) -> (RecordFile, Vec<KeptRun>) {
    let (file, found) = RecordFile::open(&folder.path().join("hand"), now_ms).expect("opens");
    (file, found.runs)
}

fn text(folder: &TempDir) -> String {
    fs::read_to_string(folder.path().join("hand").join(FILE)).expect("a file")
}

fn plant(folder: &TempDir, text: &str) {
    fs::create_dir_all(folder.path().join("hand")).expect("a folder");
    fs::write(folder.path().join("hand").join(FILE), text).expect("a file");
}

#[test]
fn the_last_line_of_a_step_stands_for_it_and_one_that_never_went_out_is_gone() {
    let folder = tempfile::tempdir().expect("a folder");
    let id = Uuid::new_v4();
    let (mut file, none) = opened(&folder, NOW);
    assert!(none.is_empty());
    file.began(id, &began(NOW)).expect("writes");
    for one in [
        step(1, Became::Sent),
        step(1, Became::Changed),
        step(2, Became::Sent),
    ] {
        file.step(id, &one).expect("writes");
    }
    file.unsent(id, 2).expect("writes");
    let ended = Ended {
        ending: Ending::Changed {
            after: "등록".into(),
            new: None,
        },
        at_ms: NOW + 9,
        read_at_ms: None,
    };
    file.ended(id, &ended).expect("writes");
    drop(file);
    let first = text(&folder).lines().next().map(str::to_owned);
    let first = first.expect("a line");
    assert!(
        first.starts_with(r#"{"v":1,"r":""#) && first.contains(r#""began":{"#),
        "{first}"
    );

    let (_, runs) = opened(&folder, NOW);
    let run = KeptRun {
        id,
        began: began(NOW),
        steps: vec![step(1, Became::Changed)],
        ended: Some(ended),
    };
    assert_eq!(runs, [run]);
}

/// As a full disk leaves it: the first line of the run is written, and the step after it only at the
/// second try.
#[test]
fn a_run_whose_first_line_is_there_twice_is_one_and_keeps_its_steps() {
    let folder = tempfile::tempdir().expect("a folder");
    let id = Uuid::new_v4();
    let (mut file, _) = opened(&folder, NOW);
    file.began(id, &began(NOW)).expect("writes");
    file.step(id, &step(1, Became::Changed)).expect("writes");
    file.began(id, &began(NOW + 5)).expect("writes");
    file.step(id, &step(2, Became::Sent)).expect("writes");
    drop(file);
    let (_, runs) = opened(&folder, NOW);
    let run = KeptRun {
        id,
        began: began(NOW),
        steps: vec![step(1, Became::Changed), step(2, Became::Sent)],
        ended: None,
    };
    assert_eq!(runs, [run]);
}

#[test]
fn a_run_goes_after_thirty_days_and_the_others_stay() {
    let folder = tempfile::tempdir().expect("a folder");
    let (mut file, _) = opened(&folder, NOW);
    let (late, recent) = (Uuid::new_v4(), Uuid::new_v4());
    for (id, at) in [(late, NOW), (recent, NOW + KEPT_FOR_MS)] {
        file.began(id, &began(at)).expect("writes");
        file.step(id, &step(1, Became::Sent)).expect("writes");
    }
    drop(file);
    let (_, runs) = opened(&folder, NOW + KEPT_FOR_MS + 1);
    assert_eq!(runs.iter().map(|run| run.id).collect::<Vec<_>>(), [recent]);
    assert!(!text(&folder).contains(&late.to_string()));
}

#[test]
fn a_record_that_grew_too_long_keeps_its_newest_runs_whole() {
    let folder = tempfile::tempdir().expect("a folder");
    let runs: Vec<Uuid> = (0..6_000).map(|_| Uuid::new_v4()).collect();
    let mut lines = String::new();
    for id in &runs {
        let (began, says) = (Some(FORMAT), Says::Began(began(NOW)));
        for (v, says) in [(began, says), (None, Says::Step(step(1, Became::Sent)))] {
            let line = Line { v, r: *id, says };
            lines += &(serde_json::to_string(&line).expect("writes") + "\n");
        }
    }
    assert!(lines.len() > CUT_PAST_BYTES);
    plant(&folder, &lines);
    let (_, kept) = opened(&folder, NOW);
    assert!(text(&folder).len() <= KEPT_BYTES);
    assert_eq!(kept.last().map(|run| run.id), runs.last().copied());
    assert!(kept.len() < runs.len() && kept.iter().all(|run| run.steps.len() == 1));
}

#[test]
fn a_file_knows_when_it_holds_too_much_while_it_is_open() {
    let folder = tempfile::tempdir().expect("a folder");
    let (mut file, _) = opened(&folder, NOW);
    assert!(!file.holds_too_much(NOW + KEPT_FOR_MS * 2), "it is empty");
    file.began(Uuid::new_v4(), &began(NOW)).expect("writes");
    file.began(Uuid::new_v4(), &began(NOW + 5)).expect("writes");
    assert!(!file.holds_too_much(NOW + KEPT_FOR_MS));
    assert!(file.holds_too_much(NOW + KEPT_FOR_MS + 1));
    drop(file);
    let (file, runs) = opened(&folder, NOW + KEPT_FOR_MS + 1);
    assert_eq!(runs.len(), 1);
    assert!(!file.holds_too_much(NOW + KEPT_FOR_MS + 1));
}

#[test]
fn a_newer_hand_record_is_kept_as_it_is() {
    let folder = tempfile::tempdir().expect("a folder");
    let id = Uuid::new_v4();
    let newer = format!("{{\"v\":2,\"r\":\"{id}\",\"other\":1}}\n");
    let late = Line {
        v: Some(FORMAT),
        r: Uuid::new_v4(),
        says: Says::Began(began(0)),
    };
    let held = newer + &serde_json::to_string(&late).expect("writes") + "\n";
    plant(&folder, &held);
    let (mut file, runs) = opened(&folder, NOW);
    assert!(runs.is_empty());
    file.began(id, &began(NOW)).expect("writes");
    assert!(!file.holds_too_much(NOW + KEPT_FOR_MS * 2));
    assert!(text(&folder).starts_with(&held));
}

#[cfg(unix)]
#[test]
fn only_this_account_can_read_the_record() {
    use std::os::unix::fs::PermissionsExt;
    let folder = tempfile::tempdir().expect("a folder");
    let _file = opened(&folder, NOW);
    let mode = |place: &Path| {
        fs::metadata(place)
            .expect("it is there")
            .permissions()
            .mode()
            & 0o777
    };
    let hand = folder.path().join("hand");
    assert_eq!(mode(&hand), 0o700);
    assert_eq!(mode(&hand.join(FILE)), 0o600);
}

#[test]
fn a_secret_that_an_older_atlas_wrote_down_is_masked_as_the_file_is_opened() {
    let folder = tempfile::tempdir().expect("a folder");
    let id = Uuid::new_v4();
    let (mut file, _) = opened(&folder, NOW);
    for id in [id, Uuid::new_v4()] {
        file.began(id, &began(NOW)).expect("writes");
        let written = HandStep {
            act: ActKind::Write,
            part: "Password".into(),
            text: Some("swordfish".into()),
            what: Some("swordfish".into()),
            ..step(1, Became::Changed)
        };
        file.step(id, &written).expect("writes");
        let ending = Ending::Shown {
            what: "swordfish".into(),
            within: None,
        };
        let ended = Ended {
            ending,
            at_ms: NOW + 9,
            read_at_ms: None,
        };
        file.ended(id, &ended).expect("writes");
    }
    drop(file);
    let before = text(&folder);
    assert!(before.contains("swordfish"));
    let (file, runs) = opened(&folder, NOW);
    drop(file);
    assert_eq!(runs.len(), 2);
    for run in &runs {
        assert_eq!(run.steps[0].text.as_deref(), Some("••••"));
    }
    assert!(!text(&folder).contains("swordfish"), "{}", text(&folder));
    assert_eq!(opened(&folder, NOW).1, runs);

    let newer = before.replace("{\"v\":1,", "{\"v\":2,") + &before;
    plant(&folder, &newer);
    let (_, runs) = opened(&folder, NOW);
    assert_eq!(text(&folder), newer);
    assert!(!format!("{runs:?}").contains("swordfish"));
}

/// The one was torn as it was written, the other lost the line its run begins with.
#[test]
fn a_line_that_cannot_be_read_or_is_of_no_run_goes_with_its_secret() {
    let folder = tempfile::tempdir().expect("a folder");
    let id = Uuid::new_v4();
    let (mut file, _) = opened(&folder, NOW);
    file.began(id, &began(NOW)).expect("writes");
    file.step(id, &step(1, Became::Changed)).expect("writes");
    drop(file);
    let whole = text(&folder);
    let torn = r#"{"r":"x","step":{"text":"sk-madeup0123456789abcdef"#;
    let lost = json!({ "r": Uuid::new_v4(), "step": {
        "n": 1, "act": "write", "part": "Password", "text": "swordfish", "became": "changed", "what": null,
    } });
    plant(&folder, &format!("{whole}{torn}\n{lost}\n"));
    let (_, runs) = opened(&folder, NOW);
    assert_eq!((runs.len(), text(&folder)), (1, whole));
}
