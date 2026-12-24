//! `reading.ts` and `failure.ts` in `src/shared/contract/` are written from this crate's types and
//! committed; this test fails while a file and its types differ.

#![expect(
    clippy::disallowed_methods,
    reason = "this test reads and writes a generated source file, which is no vault"
)]

use std::convert::Infallible;
use std::path::Path;

use atlas_contract::page_types::PageTypes;
use atlas_contract::{
    DoorCode, FailureClass, FailureCode, Operation, OperationFailure, Query, Reading, lists_codes,
};
use ts_rs::TS;

const COMMAND: &str = "ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p atlas-contract --test generated_types";

#[test]
fn the_committed_typescript_matches_the_rust_types() {
    let types = || PageTypes::new("NoOperations");
    matches_the_committed("reading.ts", &types().shared::<Reading>().text(COMMAND));
    matches_the_committed(
        "failure.ts",
        &types()
            .shared::<OperationFailure>()
            .codes::<DoorCode>(
                "DoorCode",
                "What the dispatcher answers by itself, whichever operation was asked.",
            )
            .text(COMMAND),
    );
}

fn matches_the_committed(file: &str, generated: &str) {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../src/shared/contract")
        .join(file);
    if std::env::var_os("ATLAS_WRITE_CONTRACT").is_some() {
        std::fs::write(&path, generated).expect("the TypeScript file is written");
    }
    let committed = std::fs::read_to_string(&path)
        .unwrap_or_default()
        .replace("\r\n", "\n");
    assert!(
        committed == generated,
        "[T5] src/shared/contract/{file} differs from the Rust types; run `{COMMAND}`"
    );
}

#[test]
#[should_panic(expected = "two Rust types reach the page as Reading")]
fn one_name_is_never_two_types() {
    #[derive(TS)]
    #[ts(rename = "Reading")]
    struct Another;

    let _ = PageTypes::new("NoOperations")
        .shared::<Reading>()
        .shared::<Another>();
}

#[test]
#[should_panic(expected = "the summary of shelf_book is one sentence on one line")]
fn a_summary_is_one_sentence() {
    struct ShelfBook;

    impl Operation for ShelfBook {
        const NAME: &'static str = "shelf_book";
        const SUMMARY: &'static str = "The title at one place. Read from memory.";
    }

    impl Query for ShelfBook {
        const NEVER_WAITS: &'static str = "in memory";
        type Input = Option<bool>;
        type Output = String;
        type Failure = Infallible;
    }

    let _ = PageTypes::new("ShelfOperations").query::<ShelfBook>();
}

#[test]
fn an_operation_names_its_own_codes_and_those_of_what_its_failure_holds() {
    enum DoorRefused {
        DoorShut,
    }

    #[lists_codes]
    impl FailureCode for DoorRefused {
        fn code(&self) -> &'static str {
            match self {
                Self::DoorShut => "door-shut",
            }
        }

        fn class(&self) -> FailureClass {
            FailureClass::Outside
        }
    }

    enum ShelfFailure {
        Door(DoorRefused),
        BookGone,
    }

    #[lists_codes]
    impl FailureCode for ShelfFailure {
        fn code(&self) -> &'static str {
            match self {
                Self::Door(refused) => refused.code(),
                Self::BookGone => "book-gone",
            }
        }

        fn class(&self) -> FailureClass {
            match self {
                Self::Door(refused) => refused.class(),
                Self::BookGone => FailureClass::Changed,
            }
        }
    }

    struct ShelfBook;

    impl Operation for ShelfBook {
        const NAME: &'static str = "shelf_book";
        const SUMMARY: &'static str = "The title at one place.";
    }

    impl Query for ShelfBook {
        const NEVER_WAITS: &'static str = "in memory";
        type Input = Option<bool>;
        type Output = String;
        type Failure = ShelfFailure;
    }

    for failure in [
        ShelfFailure::Door(DoorRefused::DoorShut),
        ShelfFailure::BookGone,
    ] {
        assert!(ShelfFailure::codes().contains(failure.code()));
    }
    let text = PageTypes::new("ShelfOperations")
        .query::<ShelfBook>()
        .text(COMMAND);
    assert!(
        text.contains("output: string; code: 'book-gone' | 'door-shut' };"),
        "{text}"
    );
}
