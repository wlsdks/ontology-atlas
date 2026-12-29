//! An act that only removes output which is made again, on a disk with no room for its line.

use std::convert::Infallible;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};

use act_door::{
    Became, CatalogueBuilder, Cleared, Door, EffectOf, LineFollows, OfferOf, Offered, Performs,
    Record, RuleHalt, Turns,
};
use atlas_contract::{Act, Budget, Operation, wire};
use confined_files::fault_points::{Fault, FaultRun};
use serde_json::{Value, json};

use crate::world::World;
use crate::{Atlas, RUNTIME, acts, endings};

struct ProbeRemade;

#[wire(input)]
struct ProbeRemadeInput {
    targets: u8,
    then: Then,
}

#[wire(input)]
#[derive(Clone, Copy)]
enum Then {
    ThereIsRoom,
    TheDiskStaysFull,
    AtlasDies,
}

struct Folder {
    n: u8,
    then: Then,
}

#[derive(PartialEq)]
struct Number(usize);

/// The full disk a test plants, which the first removal may end.
type Disk = Arc<Mutex<Option<FaultRun>>>;

struct Builds {
    world: World,
    disk: Disk,
}

impl Operation for ProbeRemade {
    const NAME: &'static str = "probe_remade";
    const SUMMARY: &'static str = "Removes output that is made again.";
}

impl Act for ProbeRemade {
    type Input = ProbeRemadeInput;
    type Shown = ();
    type Did = u8;
    type Failure = Infallible;
}

impl Builds {
    #[expect(
        clippy::needless_pass_by_value,
        reason = "an effect spends its proof, so it is good for one change"
    )]
    fn remove<Line>(&self, cleared: Cleared<'_, Folder, Number, Line>) -> Became<u8, Infallible> {
        self.world.add(cleared.turn());
        match cleared.target().then {
            Then::ThereIsRoom => drop(self.disk.lock().unwrap().take()),
            Then::TheDiskStaysFull => {}
            Then::AtlasDies => std::process::abort(),
        }
        Became::Done(cleared.target().n)
    }
}

impl Performs<ProbeRemade> for Builds {
    type Target = Folder;
    type Seen = Number;
    const REMOVES_REMADE: Option<EffectOf<ProbeRemade, Self, LineFollows>> = Some(Self::remove);

    fn offer(&self, input: ProbeRemadeInput, _: &Budget) -> OfferOf<ProbeRemade, Self> {
        let ProbeRemadeInput { targets, then } = input;
        let one = |n| (Folder { n, then }, Number(self.world.number()));
        Ok(Offered {
            shown: (),
            targets: (0..targets).map(one).collect(),
        })
    }

    fn look(&self, _: &Folder) -> Result<Number, Infallible> {
        Ok(Number(self.world.number()))
    }

    fn recorded(folder: &Folder, _: &Number) -> Record {
        Record::default().number("n", folder.n.into())
    }

    fn perform(&self, cleared: Cleared<'_, Folder, Number>) -> Became<u8, Infallible> {
        self.remove(cleared)
    }
}

/// Both kinds of act over one door.
fn over(data: &Path) -> (Atlas, Disk) {
    let turns = Turns::shared_with_nobody();
    let door = Door::with_log_in(data.join("app"), turns.clone());
    let world = World::new(data.to_path_buf(), door.clone());
    let disk = Disk::default();
    let mut catalogue = CatalogueBuilder::with_door(door.clone());
    acts::register(&mut catalogue, &world);
    catalogue.act::<ProbeRemade>(Builds {
        world: world.clone(),
        disk: Arc::clone(&disk),
    });
    let atlas = Atlas {
        catalogue: catalogue.build().unwrap(),
        door,
        turns,
        world,
        data: data.to_path_buf(),
    };
    (atlas, disk)
}

fn offer(atlas: &Atlas, targets: u8, then: &str) -> Value {
    atlas.offer_of("probe_remade", &json!({ "targets": targets, "then": then }))
}

fn lines(data: &Path) -> Vec<Value> {
    let log = fs::read_to_string(data.join("app/acts.log")).unwrap();
    let whole = log
        .lines()
        .filter_map(|line| serde_json::from_str(line).ok());
    whole
        .map(|mut line: Value| {
            line.as_object_mut().unwrap().remove("at").unwrap();
            line
        })
        .collect()
}

/// The first target's line came after its change, the second's before.
fn assert_the_first_line_came_afterwards(data: &Path, offer: &Value) {
    let id = &offer["id"];
    let act = "probe_remade";
    assert_eq!(
        json!(lines(data)),
        json!([
            { "v": 1, "id": id, "n": 0, "act": act, "of": 2, "will": { "n": 0 }, "became": "done", "written": "afterwards" },
            { "v": 1, "id": id, "n": 1, "act": act, "of": 2, "will": { "n": 1 } },
            { "v": 1, "id": id, "n": 1, "became": "done" },
        ])
    );
}

const BOTH_DONE: [&str; 2] = ["done", "done"];

#[test]
fn a_disk_that_filled_up_since_the_start_lets_go_of_what_is_made_again_and_nothing_else() {
    let data = tempfile::tempdir().unwrap();
    let (atlas, disk) = over(data.path());
    let _taken_at_start = atlas.door.unended().unwrap();
    let full = FaultRun::under(&data.path().join("app"), 1, Fault::DiskFull);
    *disk.lock().unwrap() = Some(full);

    let other = atlas.offer(1, "add");
    assert_eq!(endings(atlas.pressed(&other)), ["cannot-record"]);
    assert_eq!(atlas.effects(), 0);

    let offer = offer(&atlas, 2, "there-is-room");
    let told = atlas.pressed(&offer).unwrap();
    assert_eq!(
        told,
        json!([{ "kind": "done", "did": 0 }, { "kind": "done", "did": 1 }])
    );
    assert_eq!(atlas.effects(), 2);
    assert_the_first_line_came_afterwards(data.path(), &offer);
    drop(atlas);
    let next = Atlas::over(data.path());
    assert!(
        next.door.unended().unwrap().is_empty(),
        "each has its ending"
    );
}

#[test]
fn a_first_press_on_a_full_disk_without_a_log_makes_it_once_there_is_room() {
    // From the folder, from the lock file and from the log on, there is no room.
    for full_from in [0, 1, 3] {
        let data = tempfile::tempdir().unwrap();
        let app = data.path().join("app");
        let (atlas, disk) = over(data.path());
        let full = FaultRun::under(&app, full_from, Fault::DiskFull);
        *disk.lock().unwrap() = Some(full);
        let offer = offer(&atlas, 2, "there-is-room");
        assert_eq!(endings(atlas.pressed(&offer)), BOTH_DONE);
        assert_the_first_line_came_afterwards(data.path(), &offer);
    }
}

#[test]
fn a_first_press_on_a_full_disk_without_a_log_refuses_every_other_act() {
    let data = tempfile::tempdir().unwrap();
    let (atlas, _) = over(data.path());
    let offer = atlas.offer(1, "add");
    {
        let _full = FaultRun::under(&data.path().join("app"), 0, Fault::DiskFull);
        assert_eq!(atlas.pressed(&offer), Err("cannot-record"));
    }
    assert_eq!(atlas.effects(), 0);
    assert_eq!(endings(atlas.pressed(&offer)), ["done"], "its offer stands");
}

#[test]
fn a_disk_that_stays_full_stops_no_target_and_the_answer_says_what_has_no_line() {
    let data = tempfile::tempdir().unwrap();
    let (atlas, _) = over(data.path());
    let _full = FaultRun::under(&data.path().join("app"), 0, Fault::DiskFull);
    let (heard, steps) = std::sync::mpsc::channel();
    let offer = offer(&atlas, 2, "the-disk-stays-full");
    let press = atlas.press_telling(
        &offer,
        Box::new(move |step| heard.send(step.disk_error().is_some()).unwrap()),
    );
    let told = RUNTIME.block_on(press).unwrap().unwrap();
    assert_eq!(
        told,
        json!([
            { "kind": "done", "did": 0, "isUnrecorded": true },
            { "kind": "done", "did": 1, "isUnrecorded": true },
        ])
    );
    assert_eq!(atlas.effects(), 2);
    assert_eq!(steps.iter().collect::<Vec<_>>(), [false, true, false, true]);
}

#[test]
fn a_late_line_that_did_not_reach_the_disk_is_no_line() {
    let data = tempfile::tempdir().unwrap();
    let (atlas, disk) = over(data.path());
    let _taken = atlas.door.unended().unwrap();
    let log = data.path().join("app/acts.log");
    // Met once the full disk is gone: the two halves of the late line, then its flush.
    let _its_flush = FaultRun::under(&log, 2, Fault::Fails);
    *disk.lock().unwrap() = Some(FaultRun::under(&log, 0, Fault::DiskFull));
    let offer = offer(&atlas, 1, "there-is-room");
    let told = atlas.pressed(&offer).unwrap();
    assert_eq!(
        told,
        json!([{ "kind": "done", "did": 0, "isUnrecorded": true }])
    );
}

#[test]
fn a_target_that_changed_is_left_alone_on_a_full_disk_too() {
    let data = tempfile::tempdir().unwrap();
    let (atlas, _) = over(data.path());
    let _full = FaultRun::under(&data.path().join("app"), 0, Fault::DiskFull);
    let offer = offer(&atlas, 1, "the-disk-stays-full");
    atlas.world.change_the_number();
    assert_eq!(endings(atlas.pressed(&offer)), ["target-changed"]);
    assert_eq!(atlas.effects(), 0);
}

#[test]
fn any_other_error_than_a_full_disk_refuses_what_is_made_again_as_every_act() {
    let data = tempfile::tempdir().unwrap();
    let (atlas, _) = over(data.path());
    let app = data.path().join("app");
    let offer = offer(&atlas, 1, "the-disk-stays-full");
    fs::write(&app, "a file where the folder would be").unwrap();
    assert_eq!(atlas.pressed(&offer), Err("cannot-record"));
    fs::remove_file(&app).unwrap();
    {
        let _no_locks_here = FaultRun::under(&app.join("acts.lock"), 1, Fault::Fails);
        assert_eq!(atlas.pressed(&offer), Err("cannot-lock-record"));
    }
    {
        let other = Atlas::over(data.path());
        let _held = other.door.unended().unwrap();
        assert_eq!(atlas.pressed(&offer), Err("another-atlas"));
    }
    let _taken = atlas.door.unended().unwrap();
    let _its_flush = FaultRun::under(&app.join("acts.log"), 2, Fault::Fails);
    assert_eq!(endings(atlas.pressed(&offer)), ["cannot-record"]);
    assert_eq!(atlas.effects(), 0);
}

fn by_rule(atlas: &Atlas, targets: u8, then: Then) -> Result<(), RuleHalt<Infallible>> {
    let builds = Arc::new(Builds {
        world: atlas.world.clone(),
        disk: Disk::default(),
    });
    let input = ProbeRemadeInput { targets, then };
    let budget = Budget::of(ProbeRemade::DEADLINE);
    atlas
        .door
        .by_rule::<ProbeRemade, _>(&builds, input, &budget, &(Box::new(|_| {}) as _))
}

#[test]
fn what_a_rule_removes_has_its_lines_and_they_say_that_a_rule_began_it() {
    let data = tempfile::tempdir().unwrap();
    let (atlas, _) = over(data.path());
    by_rule(&atlas, 2, Then::ThereIsRoom).unwrap();
    assert_eq!(atlas.effects(), 2);
    let said = |line: &Value| {
        (
            line["n"].clone(),
            line["by"].clone(),
            line["became"].clone(),
        )
    };
    assert_eq!(
        lines(data.path()).iter().map(said).collect::<Vec<_>>(),
        [
            (json!(0), json!("rule"), Value::Null),
            (json!(0), Value::Null, json!("done")),
            (json!(1), json!("rule"), Value::Null),
            (json!(1), Value::Null, json!("done")),
        ]
    );
}

#[test]
fn a_rule_makes_room_on_a_full_disk_and_its_late_line_says_so() {
    let data = tempfile::tempdir().unwrap();
    let (atlas, disk) = over(data.path());
    let _taken = atlas.door.unended().unwrap();
    let full = FaultRun::under(&data.path().join("app"), 1, Fault::DiskFull);
    *disk.lock().unwrap() = Some(full);
    let builds = Arc::new(Builds {
        world: atlas.world.clone(),
        disk,
    });
    let input = ProbeRemadeInput {
        targets: 1,
        then: Then::ThereIsRoom,
    };
    let budget = Budget::of(ProbeRemade::DEADLINE);
    let on_step = Box::new(|_| {}) as _;
    let door = &atlas.door;
    door.by_rule::<ProbeRemade, _>(&builds, input, &budget, &on_step)
        .unwrap();
    let lines = lines(data.path());
    let [line] = &lines[..] else {
        panic!("{lines:?}");
    };
    assert_eq!(
        (&line["by"], &line["written"]),
        (&json!("rule"), &json!("afterwards"))
    );
}

struct ProbeForward;

#[wire(input)]
struct ProbeForwardInput {}

impl Operation for ProbeForward {
    const NAME: &'static str = "probe_forward";
    const SUMMARY: &'static str = "Moves a branch forward.";
}

impl Act for ProbeForward {
    type Input = ProbeForwardInput;
    type Shown = ();
    type Did = ();
    type Failure = Infallible;
}

struct Branch {
    world: World,
    folder: PathBuf,
}

impl Performs<ProbeForward> for Branch {
    type Target = PathBuf;
    type Seen = Number;
    const ONLY_MOVES_A_BRANCH_FORWARD: bool = true;

    fn offer(&self, _: ProbeForwardInput, _: &Budget) -> OfferOf<ProbeForward, Self> {
        let number = Number(self.world.number());
        Ok(Offered {
            shown: (),
            targets: vec![(self.folder.clone(), number)],
        })
    }

    fn look(&self, _: &PathBuf) -> Result<Number, Infallible> {
        Ok(Number(self.world.number()))
    }

    fn recorded(folder: &PathBuf, _: &Number) -> Record {
        Record::default()
            .in_repository(folder)
            .name("branch", "main")
    }

    fn perform(&self, cleared: Cleared<'_, PathBuf, Number>) -> Became<(), Infallible> {
        self.world.add(cleared.turn());
        Became::Done(())
    }
}

fn move_by_rule(atlas: &Atlas, folder: &Path) -> Result<(), RuleHalt<Infallible>> {
    let branch = Arc::new(Branch {
        world: atlas.world.clone(),
        folder: folder.to_path_buf(),
    });
    let budget = Budget::of(ProbeForward::DEADLINE);
    let on_step = Box::new(|_| {}) as _;
    let door = &atlas.door;
    door.by_rule::<ProbeForward, _>(&branch, ProbeForwardInput {}, &budget, &on_step)
}

#[test]
fn a_rule_moves_a_branch_only_with_its_line_and_the_log_tells_the_move_of_its_repository() {
    let data = tempfile::tempdir().unwrap();
    let (atlas, _) = over(data.path());
    let (shop, other) = (data.path().join("shop"), data.path().join("other"));
    let _taken = atlas.door.unended().unwrap();
    {
        let _full = FaultRun::under(&data.path().join("app"), 0, Fault::DiskFull);
        let _ = move_by_rule(&atlas, &shop);
    }
    assert_eq!(atlas.effects(), 0, "[I6] a branch moved without its line");

    move_by_rule(&atlas, &shop).unwrap();
    move_by_rule(&atlas, &other).unwrap();
    move_by_rule(&atlas, &shop).unwrap();
    let made = |folder: &Path, most| atlas.door.made::<ProbeForward>(folder, most).unwrap();
    let of_shop = made(&shop, 9);
    assert_eq!(of_shop.len(), 2);
    assert!(of_shop.iter().all(|one| one.will["branch"] == "main"));
    assert!(of_shop[0].at >= of_shop[1].at, "the newest first");
    assert_eq!(made(&shop, 1), of_shop[..1]);
    assert_eq!(made(&other, 9).len(), 1);
}

#[test]
fn a_rule_begins_nothing_once_atlas_closes() {
    let data = tempfile::tempdir().unwrap();
    let (atlas, _) = over(data.path());
    atlas.door.close();
    let refused = by_rule(&atlas, 1, Then::ThereIsRoom).unwrap_err();
    assert!(
        matches!(&refused, RuleHalt::Refused(why) if why.code() == "app-closing"),
        "{refused:?}"
    );
    assert_eq!(atlas.effects(), 0);
}

/// A second program: the test below starts it on a disk that is full in the middle of the first line.
#[test]
#[ignore = "another test starts it"]
fn a_second_atlas_removes_and_dies_before_the_line() {
    let data = std::env::var_os("PROBE_DATA").unwrap();
    let (atlas, _) = over(Path::new(&data));
    let _taken = atlas.door.unended().unwrap();
    let log = Path::new(&data).join("app/acts.log");
    let _full = FaultRun::under(&log, 1, Fault::DiskFull);
    let offer = offer(&atlas, 1, "atlas-dies");
    let _ = atlas.pressed(&offer);
}

#[test]
fn a_start_after_a_death_before_the_late_line_has_no_word_of_the_change() {
    let data = tempfile::tempdir().unwrap();
    let test = "door::full_disk::a_second_atlas_removes_and_dies_before_the_line";
    let ended = Command::new(std::env::current_exe().unwrap())
        .args([test, "--ignored", "--exact", "--nocapture"])
        .env("PROBE_DATA", data.path())
        .status();
    assert!(!ended.unwrap().success(), "it died");
    let log = fs::read_to_string(data.path().join("app/acts.log")).unwrap();
    assert!(!log.is_empty(), "the half of a line it had room for");
    let next = Atlas::over(data.path());
    assert_eq!(next.effects(), 1, "the change was made");
    assert!(next.door.unended().unwrap().is_empty());
    assert!(next.log().is_empty(), "and no line says that it was not");
}

struct ProbeEnded;

#[wire(input)]
struct ProbeEndedInput {}

impl Operation for ProbeEnded {
    const NAME: &'static str = "probe_ended";
    const SUMMARY: &'static str = "Takes away what goes on by itself.";
}

impl Act for ProbeEnded {
    type Input = ProbeEndedInput;
    type Shown = ();
    type Did = u8;
    type Failure = Infallible;
}

struct Stops {
    world: World,
}

impl Stops {
    #[expect(
        clippy::needless_pass_by_value,
        reason = "an effect spends its proof, so it is good for one change"
    )]
    fn stop<Line>(&self, cleared: Cleared<'_, (), Number, Line>) -> Became<u8, Infallible> {
        self.world.add(cleared.turn());
        Became::Done(0)
    }
}

/// The same act, by which of the two it declares.
macro_rules! declares {
    ($performer:ident, $declaration:ident) => {
        struct $performer(Stops);

        impl Performs<ProbeEnded> for $performer {
            type Target = ();
            type Seen = Number;
            const $declaration: Option<EffectOf<ProbeEnded, Self, LineFollows>> =
                Some(|this, cleared| this.0.stop(cleared));

            fn offer(&self, _: ProbeEndedInput, _: &Budget) -> OfferOf<ProbeEnded, Self> {
                Ok(Offered {
                    shown: (),
                    targets: vec![((), Number(self.0.world.number()))],
                })
            }

            fn look(&self, (): &()) -> Result<Number, Infallible> {
                Ok(Number(self.0.world.number()))
            }

            fn recorded((): &(), _: &Number) -> Record {
                Record::default()
            }

            fn perform(&self, cleared: Cleared<'_, (), Number>) -> Became<u8, Infallible> {
                self.0.stop(cleared)
            }
        }
    };
}

declares!(OnlyTakesAway, ONLY_TAKES_AWAY);
declares!(NeedsNoLog, NEEDS_NO_LOG);

fn that_ends<P: Performs<ProbeEnded>>(data: &Path, performer: impl FnOnce(Stops) -> P) -> Atlas {
    let turns = Turns::shared_with_nobody();
    let door = Door::with_log_in(data.join("app"), turns.clone());
    let world = World::new(data.to_path_buf(), door.clone());
    let mut catalogue = CatalogueBuilder::with_door(door.clone());
    catalogue.act::<ProbeEnded>(performer(Stops {
        world: world.clone(),
    }));
    Atlas {
        catalogue: catalogue.build().unwrap(),
        door,
        turns,
        world,
        data: data.to_path_buf(),
    }
}

/// Both acts over a log with the same trouble, which `trouble` plants anew for each.
fn assert_only_one_that_needs_no_log_is_made<T>(code: &str, trouble: impl Fn(&Path) -> T) {
    let data = tempfile::tempdir().unwrap();
    let takes_away = that_ends(data.path(), OnlyTakesAway);
    let needs_none = that_ends(data.path(), NeedsNoLog);
    let offer = |atlas: &Atlas| atlas.offer_of("probe_ended", &json!({}));
    {
        let _trouble = trouble(data.path());
        assert_eq!(takes_away.pressed(&offer(&takes_away)), Err(code));
        assert_eq!(takes_away.effects(), 0);
    }
    let _trouble = trouble(data.path());
    let told = needs_none.pressed(&offer(&needs_none));
    assert_eq!(endings(told), ["done"], "{code}");
    assert_eq!(needs_none.effects(), 1);
}

#[test]
fn an_act_that_needs_no_log_is_made_whatever_is_wrong_with_it_and_one_that_only_takes_away_is_not()
{
    assert_only_one_that_needs_no_log_is_made("cannot-record", |data| {
        FaultRun::under(&data.join("app"), 0, Fault::Fails)
    });
    assert_only_one_that_needs_no_log_is_made("cannot-lock-record", |data| {
        FaultRun::under(&data.join("app/acts.lock"), 1, Fault::Fails)
    });
    assert_only_one_that_needs_no_log_is_made("another-atlas", |data| {
        let other = Atlas::over(data);
        other.door.unended().unwrap();
        other
    });
}

#[test]
fn an_act_without_its_line_says_so_and_has_it_again_once_the_log_is_free() {
    let data = tempfile::tempdir().unwrap();
    let atlas = that_ends(data.path(), NeedsNoLog);
    let press = || atlas.pressed(&atlas.offer_of("probe_ended", &json!({})));
    let other = Atlas::over(data.path());
    other.door.unended().unwrap();
    assert_eq!(
        press().unwrap(),
        json!([{ "kind": "done", "did": 0, "isUnrecorded": true }])
    );
    drop(other);
    assert_eq!(press().unwrap(), json!([{ "kind": "done", "did": 0 }]));
}
