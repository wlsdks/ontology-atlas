use std::sync::LazyLock;
use std::thread;

use atlas_contract::{Answers, FailureCode, Fetch, Fetches, Operation, Query};
use serde::{Deserialize, Serialize, Serializer};
use serde_json::{Value, json};

use super::{Catalogue, CatalogueBuilder, Dispatched, DuplicateOperation};
use crate::{Defect, Failure, PageMint};

static MINT: LazyLock<PageMint> =
    LazyLock::new(|| PageMint::take().expect("only these tests take the mint"));

struct Shelf;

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
    type Input = ();
    type Output = String;
    type Failure = ShelfBookFailure;
}

impl Fetches<ReaderThread> for Shelf {
    fn fetch(&self, (): ()) -> Result<String, ShelfBookFailure> {
        Ok(format!("{:?}", thread::current().id()))
    }
}

struct FallenShelf;

impl Operation for FallenShelf {
    const NAME: &'static str = "fallen_shelf";
}

impl Query for FallenShelf {
    type Input = ();
    type Output = ();
    type Failure = ShelfBookFailure;
}

impl Answers<FallenShelf> for Shelf {
    fn answer(&self, (): ()) -> Result<(), ShelfBookFailure> {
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
    type Input = ();
    type Output = Unwritable;
    type Failure = ShelfBookFailure;
}

impl Answers<TornPage> for Shelf {
    fn answer(&self, (): ()) -> Result<Unwritable, ShelfBookFailure> {
        Ok(Unwritable)
    }
}

fn library() -> Catalogue {
    let mut builder = CatalogueBuilder::default();
    builder.query::<ShelfBook>(Shelf);
    builder.query::<FallenShelf>(Shelf);
    builder.query::<TornPage>(Shelf);
    builder.fetch::<ReaderThread>(Shelf);
    builder.build().expect("four names, none twice")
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
    let Ok(Dispatched::Pending(fetch)) = ask("reader_thread", &Value::Null) else {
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
fn an_input_that_names_its_own_caller_is_refused() {
    let failure = answered(
        "shelf_book",
        &json!({ "shelfPosition": 1, "caller": "person" }),
    )
    .unwrap_err();
    assert_eq!(failure.code(), "invalid-input");
    let Failure::InvalidInput(reason) = failure else {
        panic!("{failure}");
    };
    assert!(reason.to_string().contains("caller"), "{reason}");
}

#[test]
fn an_operation_refuses_with_its_own_code() {
    let failure = answered("shelf_book", &json!({ "shelfPosition": 9 })).unwrap_err();
    assert_eq!(failure.code(), "no-book-there");
}

#[test]
fn a_panicking_operation_fails_its_one_call_as_a_defect() {
    let failure = answered("fallen_shelf", &Value::Null).unwrap_err();
    assert!(
        matches!(failure, Failure::Defect(Defect::Panicked)),
        "{failure}"
    );
    assert_eq!(failure.code(), "atlas-defect");
}

#[test]
fn an_answer_that_does_not_write_as_json_is_a_defect() {
    let failure = answered("torn_page", &Value::Null).unwrap_err();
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
