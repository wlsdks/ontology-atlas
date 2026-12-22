use std::sync::LazyLock;
use std::thread;

use atlas_contract::{Answers, FailureCode, Fetch, Fetches, Operation, Query};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::{Value, json};

use super::{Catalogue, CatalogueBuilder, Dispatched, DuplicateOperation};
use crate::{Defect, Failure, PageMint};

static MINT: LazyLock<PageMint> =
    LazyLock::new(|| PageMint::take().expect("only these tests take the mint"));

struct Shelf;

#[derive(Deserialize)]
struct NoInput {}

struct ShelfBook;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ShelfBookInput {
    shelf_position: usize,
}

#[derive(Debug)]
enum ShelfBookFailure {
    NoBookThere,
}

impl FailureCode for ShelfBookFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NoBookThere => "no-book-there",
        }
    }
}

impl Operation for ShelfBook {
    const NAME: &'static str = "shelf_book";
}

impl Query for ShelfBook {
    type Input = ShelfBookInput;
    type Output = &'static str;
    type Failure = ShelfBookFailure;
}

impl Answers<ShelfBook> for Shelf {
    fn answer(&self, input: ShelfBookInput) -> Result<&'static str, ShelfBookFailure> {
        ["Silas Marner", "Emma"]
            .get(input.shelf_position)
            .copied()
            .ok_or(ShelfBookFailure::NoBookThere)
    }
}

struct ReaderThread;

impl Operation for ReaderThread {
    const NAME: &'static str = "reader_thread";
}

impl Fetch for ReaderThread {
    type Input = NoInput;
    type Output = String;
    type Failure = ShelfBookFailure;
}

impl Fetches<ReaderThread> for Shelf {
    fn fetch(&self, _: NoInput) -> Result<String, ShelfBookFailure> {
        Ok(format!("{:?}", thread::current().id()))
    }
}

struct FallenShelf;

impl Operation for FallenShelf {
    const NAME: &'static str = "fallen_shelf";
}

impl Query for FallenShelf {
    type Input = NoInput;
    type Output = ();
    type Failure = ShelfBookFailure;
}

impl Answers<FallenShelf> for Shelf {
    fn answer(&self, _: NoInput) -> Result<(), ShelfBookFailure> {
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

impl Operation for TornPage {
    const NAME: &'static str = "torn_page";
}

impl Query for TornPage {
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

struct CursedQuery;

impl Operation for CursedQuery {
    const NAME: &'static str = "cursed_query";
}

impl Query for CursedQuery {
    type Input = CursedInput;
    type Output = ();
    type Failure = ShelfBookFailure;
}

impl Answers<CursedQuery> for Shelf {
    fn answer(&self, _: CursedInput) -> Result<(), ShelfBookFailure> {
        Ok(())
    }
}

struct CursedFetch;

impl Operation for CursedFetch {
    const NAME: &'static str = "cursed_fetch";
}

impl Fetch for CursedFetch {
    type Input = CursedInput;
    type Output = ();
    type Failure = ShelfBookFailure;
}

impl Fetches<CursedFetch> for Shelf {
    fn fetch(&self, _: CursedInput) -> Result<(), ShelfBookFailure> {
        Ok(())
    }
}

struct FallenReader;

impl Operation for FallenReader {
    const NAME: &'static str = "fallen_reader";
}

impl Fetch for FallenReader {
    type Input = NoInput;
    type Output = ();
    type Failure = ShelfBookFailure;
}

impl Fetches<FallenReader> for Shelf {
    fn fetch(&self, _: NoInput) -> Result<(), ShelfBookFailure> {
        panic!("the reader fell")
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
    builder.build().expect("no name twice")
}

fn ask(name: &str, input: &Value) -> Result<Dispatched, Failure> {
    library().dispatch(&MINT.caller(), name, input)
}

fn answered(name: &str, input: &Value) -> Result<String, Failure> {
    match ask(name, input)? {
        Dispatched::Answered(answer) => Ok(answer.into_string()),
        Dispatched::Pending(_) => panic!("{name} was not answered at once"),
    }
}

#[test]
fn a_query_is_answered_at_once_as_the_json_of_its_output() {
    let answer = answered("shelf_book", &json!({ "shelfPosition": 1 }));
    assert_eq!(answer.expect("a book stands there"), r#""Emma""#);
}

#[test]
fn a_fetch_runs_only_where_its_transport_runs_it() {
    let Ok(Dispatched::Pending(fetch)) = ask("reader_thread", &json!({})) else {
        panic!("a fetch waits for its transport");
    };
    let worker = thread::spawn(move || (thread::current().id(), fetch.run()));
    let (worker_id, answer) = worker.join().expect("the worker ended");
    assert_eq!(
        answer.expect("the fetch answers").into_string(),
        format!("\"{worker_id:?}\"")
    );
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
        Dispatched::Pending(fetch) => fetch.run()?,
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
        DuplicateOperation { name: "shelf_book" }
    );
}

#[test]
fn the_page_mint_is_taken_once() {
    LazyLock::force(&MINT);
    assert!(PageMint::take().is_none());
}
