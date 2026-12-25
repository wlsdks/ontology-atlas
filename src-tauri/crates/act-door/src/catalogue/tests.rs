use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
use std::sync::{Arc, Condvar, LazyLock, Mutex};
use std::thread;
use std::time::Duration;

use atlas_contract::{
    Answers, Budget, Cue, FailureClass, FailureCode, Fetch, Fetches, Gives, Halt, Operation, Query,
    Subject, WireInput, WireOutput, lists_codes, wire,
};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::{Value, json};
use tokio::runtime::{Builder, Runtime};
use tokio::time::timeout;

use super::{AnswerJson, Catalogue, CatalogueBuilder, CatalogueFault, Dispatched};
use crate::{Defect, Failure, PageMint};

static MINT: LazyLock<PageMint> =
    LazyLock::new(|| PageMint::take().expect("only these tests take the mint"));

static RUNTIME: LazyLock<Runtime> = LazyLock::new(|| {
    Builder::new_multi_thread()
        .enable_time()
        .build()
        .expect("a runtime")
});

const LONG: Duration = Duration::from_mins(1);
const SHORT: Duration = Duration::from_millis(50);

struct Shelf;

#[wire(input)]
struct NoInput {}

struct ShelfBook;

#[wire(input)]
struct ShelfBookInput {
    shelf_position: u8,
}

#[derive(Debug)]
enum ShelfBookFailure {
    NoBookThere,
}

#[lists_codes]
impl FailureCode for ShelfBookFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NoBookThere => "no-book-there",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NoBookThere => FailureClass::Changed,
        }
    }
}

impl Operation for ShelfBook {
    const NAME: &'static str = "shelf_book";
    const SUMMARY: &'static str = "The title at one place of the shelf.";
}

impl Query for ShelfBook {
    const NEVER_WAITS: &'static str = "it is in memory";
    type Input = ShelfBookInput;
    type Output = String;
    type Failure = ShelfBookFailure;
}

impl Answers<ShelfBook> for Shelf {
    fn answer(&self, input: ShelfBookInput) -> Result<String, ShelfBookFailure> {
        ["Silas Marner", "Emma"]
            .get(usize::from(input.shelf_position))
            .map(ToString::to_string)
            .ok_or(ShelfBookFailure::NoBookThere)
    }
}

struct ShelfBell;

impl Operation for ShelfBell {
    const NAME: &'static str = "shelf_bell";
    const SUMMARY: &'static str = "Rings for one place of the shelf.";
}

impl Cue for ShelfBell {
    const NEVER_WAITS: &'static str = "it adds to a list in memory";
    type Input = ShelfBookInput;
    type Failure = ShelfBookFailure;
}

/// The places it was rung for.
struct Bell(Arc<Mutex<Vec<u8>>>);

impl Gives<ShelfBell> for Bell {
    fn give(&self, input: ShelfBookInput) -> Result<(), ShelfBookFailure> {
        if input.shelf_position > 1 {
            return Err(ShelfBookFailure::NoBookThere);
        }
        self.0.lock().unwrap().push(input.shelf_position);
        Ok(())
    }
}

struct ReaderThread;

impl Operation for ReaderThread {
    const NAME: &'static str = "reader_thread";
    const SUMMARY: &'static str = "The thread a fetch reads on.";
}

impl Fetch for ReaderThread {
    const DEADLINE: Duration = LONG;
    type Input = NoInput;
    type Output = String;
    type Failure = ShelfBookFailure;
}

impl Fetches<ReaderThread> for Shelf {
    fn fetch(&self, _: NoInput, _: &Budget) -> Result<String, Halt<ShelfBookFailure>> {
        Ok(format!("{:?}", thread::current().id()))
    }
}

struct FallenShelf;

impl Operation for FallenShelf {
    const NAME: &'static str = "fallen_shelf";
    const SUMMARY: &'static str = "Nothing: it panics.";
}

impl Query for FallenShelf {
    const NEVER_WAITS: &'static str = "it is in memory";
    type Input = NoInput;
    type Output = bool;
    type Failure = ShelfBookFailure;
}

impl Answers<FallenShelf> for Shelf {
    fn answer(&self, _: NoInput) -> Result<bool, ShelfBookFailure> {
        panic!("the shelf fell")
    }
}

struct TornPage;

struct Unwritable;

impl Serialize for Unwritable {
    fn serialize<S: Serializer>(&self, _: S) -> Result<S::Ok, S::Error> {
        Err(serde::ser::Error::custom("torn"))
    }
}

impl WireOutput for Unwritable {}

impl Operation for TornPage {
    const NAME: &'static str = "torn_page";
    const SUMMARY: &'static str = "A value that does not write as JSON.";
}

impl Query for TornPage {
    const NEVER_WAITS: &'static str = "it is in memory";
    type Input = NoInput;
    type Output = Unwritable;
    type Failure = ShelfBookFailure;
}

impl Answers<TornPage> for Shelf {
    fn answer(&self, _: NoInput) -> Result<Unwritable, ShelfBookFailure> {
        Ok(Unwritable)
    }
}

struct CursedInput;

impl<'de> Deserialize<'de> for CursedInput {
    fn deserialize<D: Deserializer<'de>>(_: D) -> Result<Self, D::Error> {
        panic!("the input is cursed")
    }
}

impl WireInput for CursedInput {}

struct CursedQuery;

impl Operation for CursedQuery {
    const NAME: &'static str = "cursed_query";
    const SUMMARY: &'static str = "Nothing: its input panics.";
}

impl Query for CursedQuery {
    const NEVER_WAITS: &'static str = "it is in memory";
    type Input = CursedInput;
    type Output = bool;
    type Failure = ShelfBookFailure;
}

impl Answers<CursedQuery> for Shelf {
    fn answer(&self, _: CursedInput) -> Result<bool, ShelfBookFailure> {
        Ok(true)
    }
}

struct CursedFetch;

impl Operation for CursedFetch {
    const NAME: &'static str = "cursed_fetch";
    const SUMMARY: &'static str = "Nothing: its input panics.";
}

impl Fetch for CursedFetch {
    const DEADLINE: Duration = LONG;
    type Input = CursedInput;
    type Output = bool;
    type Failure = ShelfBookFailure;
}

impl Fetches<CursedFetch> for Shelf {
    fn fetch(&self, _: CursedInput, _: &Budget) -> Result<bool, Halt<ShelfBookFailure>> {
        Ok(true)
    }
}

struct FallenReader;

impl Operation for FallenReader {
    const NAME: &'static str = "fallen_reader";
    const SUMMARY: &'static str = "Nothing: it panics.";
}

impl Fetch for FallenReader {
    const DEADLINE: Duration = LONG;
    type Input = NoInput;
    type Output = bool;
    type Failure = ShelfBookFailure;
}

impl Fetches<FallenReader> for Shelf {
    fn fetch(&self, _: NoInput, _: &Budget) -> Result<bool, Halt<ShelfBookFailure>> {
        panic!("the reader fell")
    }
}

/// Its dead shelves stand on a mount that answers nobody until the test opens it.
struct DeadMount;

#[wire(input)]
struct DeadMountInput {
    is_dead: bool,
}

static MOUNT_OPENS: (Mutex<bool>, Condvar) = (Mutex::new(false), Condvar::new());
static HELD_BY_THE_MOUNT: AtomicUsize = AtomicUsize::new(0);

impl Operation for DeadMount {
    const NAME: &'static str = "dead_mount";
    const SUMMARY: &'static str = "Nothing until the mount answers.";
}

impl Fetch for DeadMount {
    const DEADLINE: Duration = SHORT;
    type Input = DeadMountInput;
    type Output = bool;
    type Failure = ShelfBookFailure;

    fn subject(input: &DeadMountInput) -> Option<Subject> {
        Some(Subject::of(if input.is_dead { "dead" } else { "alive" }))
    }
}

impl Fetches<DeadMount> for Shelf {
    fn fetch(&self, input: DeadMountInput, _: &Budget) -> Result<bool, Halt<ShelfBookFailure>> {
        if !input.is_dead {
            return Ok(true);
        }
        HELD_BY_THE_MOUNT.fetch_add(1, SeqCst);
        let closed = MOUNT_OPENS.0.lock().unwrap();
        drop(MOUNT_OPENS.1.wait_while(closed, |open| !*open).unwrap());
        Ok(true)
    }
}

/// Ends as its input says: when its time is up, or with a failure of its own.
struct EndedReader;

#[wire(input)]
struct EndedReaderInput {
    is_late: bool,
}

impl Operation for EndedReader {
    const NAME: &'static str = "ended_reader";
    const SUMMARY: &'static str = "Nothing: it ends as it is told.";
}

impl Fetch for EndedReader {
    const DEADLINE: Duration = LONG;
    const ASK_AGAIN: Duration = Duration::from_secs(7);
    type Input = EndedReaderInput;
    type Output = bool;
    type Failure = ShelfBookFailure;
}

impl Fetches<EndedReader> for Shelf {
    fn fetch(&self, input: EndedReaderInput, _: &Budget) -> Result<bool, Halt<ShelfBookFailure>> {
        if input.is_late {
            Budget::of(Duration::ZERO).left()?;
        }
        Err(Halt::Refused(ShelfBookFailure::NoBookThere))
    }
}

fn library() -> Catalogue {
    let mut builder = CatalogueBuilder::default();
    builder.query::<ShelfBook>(Shelf);
    builder.query::<FallenShelf>(Shelf);
    builder.query::<TornPage>(Shelf);
    builder.query::<CursedQuery>(Shelf);
    builder.fetch::<ReaderThread>(Shelf);
    builder.fetch::<CursedFetch>(Shelf);
    builder.fetch::<FallenReader>(Shelf);
    builder.fetch::<DeadMount>(Shelf);
    builder.fetch::<EndedReader>(Shelf);
    builder.build().expect("no name twice")
}

fn ask(name: &str, input: &Value) -> Result<Dispatched, Failure> {
    library().dispatch(&MINT.caller(), name, input)
}

fn answered(name: &str, input: &Value) -> Result<String, Failure> {
    match ask(name, input)? {
        Dispatched::Answered(answer) => Ok(answer.into_string()),
        _ => panic!("{name} was not answered at once"),
    }
}

#[test]
fn a_query_is_answered_at_once_as_the_json_of_its_output() {
    let answer = answered("shelf_book", &json!({ "shelfPosition": 1 }));
    assert_eq!(answer.expect("a book stands there"), r#""Emma""#);
}

#[test]
fn a_cue_is_given_once_at_once_and_a_refused_one_is_not() {
    let bell_book = Arc::default();
    let mut builder = CatalogueBuilder::default();
    builder.cue::<ShelfBell>(Bell(Arc::clone(&bell_book)));
    let shelf = builder.build().expect("no name twice");
    let ring = |place: u8| {
        let asked = json!({ "shelfPosition": place });
        match shelf.dispatch(&MINT.caller(), "shelf_bell", &asked) {
            Ok(Dispatched::Answered(answer)) => Ok(answer.into_string()),
            Ok(_) => panic!("a cue was left waiting"),
            Err(failure) => Err(failure.code()),
        }
    };
    assert_eq!(ring(1), Ok("null".to_string()));
    assert_eq!(ring(9), Err("no-book-there"));
    assert_eq!(*bell_book.lock().unwrap(), [1]);
}

fn fetched(library: &Catalogue, name: &str, input: &Value) -> Result<String, Failure> {
    match library.dispatch(&MINT.caller(), name, input)? {
        Dispatched::Pending(fetch) => RUNTIME.block_on(fetch.run()).map(AnswerJson::into_string),
        _ => panic!("{name} was answered on the thread that asked"),
    }
}

#[test]
fn a_fetch_reads_off_the_thread_that_asks() {
    let reader = fetched(&library(), "reader_thread", &json!({})).expect("the fetch answers");
    let asker = format!("{:?}", thread::current().id());
    assert_ne!(
        reader,
        json!(asker).to_string(),
        "[C4] the asker read the disk itself"
    );
}

#[test]
fn a_reader_that_never_returns_fails_on_time_and_every_other_subject_still_answers() {
    let library = library();
    let asks: Vec<_> = (0..600)
        .map(|_| {
            let asked = library.dispatch(&MINT.caller(), "dead_mount", &json!({ "isDead": true }));
            let Ok(Dispatched::Pending(fetch)) = asked else {
                panic!("a fetch waits for its transport");
            };
            RUNTIME.spawn(async { timeout(LONG, fetch.run()).await })
        })
        .collect();
    for ask in asks {
        let told = RUNTIME.block_on(ask).expect("the ask ran");
        let failure = told.expect("[C5] an asker was left waiting").unwrap_err();
        assert!(
            matches!(failure, Failure::DeadlinePassed { .. }),
            "{failure}"
        );
    }
    let held = HELD_BY_THE_MOUNT.load(SeqCst);
    let elsewhere = fetched(&library, "reader_thread", &json!({}));
    let other_shelf = fetched(&library, "dead_mount", &json!({ "isDead": false }));
    *MOUNT_OPENS.0.lock().unwrap() = true;
    MOUNT_OPENS.1.notify_all();
    assert_eq!(
        held, 2,
        "[I10] 600 asks held {held} threads: a subject has two slots"
    );
    assert!(other_shelf.is_ok(), "one dead shelf starved another");
    assert!(elsewhere.is_ok(), "one dead mount starved another read");
}

#[test]
fn a_reader_ends_late_or_with_the_failure_it_names() {
    let ended = |is_late: bool| {
        let input = json!({ "isLate": is_late });
        fetched(&library(), "ended_reader", &input).unwrap_err()
    };
    assert_eq!(ended(true).code(), "deadline-passed");
    assert_eq!(ended(false).code(), "no-book-there");
}

#[test]
fn every_failure_of_the_door_says_who_must_act() {
    let unread = serde_json::from_str::<u8>("torn").unwrap_err();
    for (failure, class) in [
        (Failure::UnknownOperation, FailureClass::Invalid),
        (Failure::InvalidInput(unread), FailureClass::Invalid),
        (
            Failure::refused(&ShelfBookFailure::NoBookThere),
            FailureClass::Changed,
        ),
        (
            Failure::DeadlinePassed { ask_again: LONG },
            FailureClass::NotNow,
        ),
        (Defect::Panicked.into(), FailureClass::Defect),
    ] {
        assert_eq!(failure.class(), class, "[R-ERR-2] {failure}");
    }
}

#[test]
fn a_failure_tells_whether_and_when_asking_again_can_help() {
    let ended = |is_late: bool| {
        let input = json!({ "isLate": is_late });
        let failure = fetched(&library(), "ended_reader", &input).unwrap_err();
        json!(failure.told())
    };
    assert_eq!(
        ended(true),
        json!({ "code": "deadline-passed", "class": "not-now", "retry": { "kind": "after", "afterMs": 7000 } }),
        "a late read says its own pause"
    );
    assert_eq!(
        ended(false),
        json!({ "code": "no-book-there", "class": "changed", "retry": { "kind": "never" } })
    );
    for (class, retry) in [
        (FailureClass::Invalid, json!({ "kind": "never" })),
        (FailureClass::NotAllowed, json!({ "kind": "never" })),
        (FailureClass::Changed, json!({ "kind": "never" })),
        (FailureClass::Superseded, json!({ "kind": "never" })),
        (
            FailureClass::NotNow,
            json!({ "kind": "after", "afterMs": 250 }),
        ),
        (FailureClass::Outside, json!({ "kind": "ask" })),
        (FailureClass::Defect, json!({ "kind": "never" })),
    ] {
        let refused = Failure::Refused { code: "any", class };
        assert_eq!(json!(refused.told())["retry"], retry, "{class:?}");
    }
}

#[test]
fn a_failure_is_told_by_the_id_of_its_own_ask() {
    let (caller, another) = (MINT.caller(), MINT.caller());
    assert_ne!(caller.request(), another.request());
    let failure = library().dispatch(&caller, "shelf_books", &json!({}));
    let told = json!(failure.unwrap_err().told_of(caller.request()));
    assert_eq!(
        told,
        json!({
            "code": "unknown-operation",
            "class": "invalid",
            "retry": { "kind": "never" },
            "requestId": caller.request().to_string(),
        }),
        "[R-ERR-4] this reply has no request id: take it from the Ask"
    );
}

#[test]
fn a_read_that_says_no_pause_is_asked_for_again_in_a_minute() {
    assert_eq!(<ReaderThread as Fetch>::ASK_AGAIN, Duration::from_mins(1));
}

#[test]
fn a_name_the_catalogue_does_not_hold_is_unknown_operation() {
    let failure = answered("shelf_books", &json!({ "shelfPosition": 1 })).unwrap_err();
    assert!(matches!(failure, Failure::UnknownOperation), "{failure}");
    assert_eq!(failure.code(), "unknown-operation");
}

#[test]
fn a_field_the_input_does_not_declare_is_refused() {
    let failure = answered(
        "shelf_book",
        &json!({ "shelfPosition": 1, "shelfColour": "green" }),
    )
    .unwrap_err();
    assert_eq!(failure.code(), "invalid-input");
    assert_eq!(
        json!(failure.told()),
        json!({ "code": "invalid-input", "class": "invalid", "retry": { "kind": "never" } }),
        "[R-VAL-4] a refusal quotes nothing of what was sent"
    );
    let Failure::InvalidInput(reason) = failure else {
        panic!("{failure}");
    };
    assert!(reason.to_string().contains("shelfColour"), "{reason}");
}

#[test]
fn an_operation_refuses_with_its_own_code() {
    let failure = answered("shelf_book", &json!({ "shelfPosition": 9 })).unwrap_err();
    assert_eq!(failure.code(), "no-book-there");
}

fn run_to_its_end(name: &str) -> Result<String, Failure> {
    let answer = match ask(name, &json!({}))? {
        Dispatched::Answered(answer) => answer,
        Dispatched::Pending(fetch) => RUNTIME.block_on(fetch.run())?,
        Dispatched::Acting(_) => panic!("{name} is no act"),
        Dispatched::Streaming(_) => panic!("{name} is no stream"),
    };
    Ok(answer.into_string())
}

#[test]
fn a_panic_in_an_answer_a_fetch_or_an_input_fails_its_one_call_as_a_defect() {
    for name in [
        "fallen_shelf",
        "fallen_reader",
        "cursed_query",
        "cursed_fetch",
    ] {
        let failure = run_to_its_end(name).unwrap_err();
        assert!(
            matches!(failure, Failure::Defect(Defect::Panicked)),
            "{name}: {failure}"
        );
        assert_eq!(failure.code(), "atlas-defect");
    }
}

#[test]
fn an_answer_that_does_not_write_as_json_is_a_defect() {
    let failure = answered("torn_page", &json!({})).unwrap_err();
    assert!(
        matches!(failure, Failure::Defect(Defect::UnwritableAnswer(_))),
        "{failure}"
    );
}

#[test]
fn two_operations_with_one_name_do_not_make_a_catalogue() {
    let mut builder = CatalogueBuilder::default();
    builder.query::<ShelfBook>(Shelf);
    builder.query::<ShelfBook>(Shelf);
    assert_eq!(
        builder.build().unwrap_err(),
        CatalogueFault::NamedTwice { name: "shelf_book" }
    );
}

#[test]
fn the_page_mint_is_taken_once() {
    LazyLock::force(&MINT);
    assert!(PageMint::take().is_none());
}
