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
    Act, DoorCode, FailureClass, FailureCode, Operation, OperationFailure, Query, Reading, Stream,
    lists_codes,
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

#[test]
fn acts_reach_the_page_in_a_map_of_their_own() {
    struct ShelfTidy;

    impl Operation for ShelfTidy {
        const NAME: &'static str = "shelf_tidy";
        const SUMMARY: &'static str = "Puts each book back.";
    }

    impl Act for ShelfTidy {
        type Input = Option<bool>;
        type Shown = String;
        type Did = ();
        type Failure = Infallible;
    }

    let row = "shelf_tidy: { kind: 'act'; input: boolean | null; shown: string; did: null; code: never };";
    let own = PageTypes::new("ShelfOperations").act::<ShelfTidy>();
    assert_eq!(own.names(), ["shelf_tidy"]);
    let own = own.text(COMMAND);
    assert!(own.contains("export interface ShelfActs {\n"), "{own}");
    assert!(own.contains(row), "{own}");
    assert!(!own.contains("ShelfOperations"), "{own}");
    let joined = PageTypes::joining("@/client", "Operations")
        .act::<ShelfTidy>()
        .text(COMMAND);
    let module =
        "declare module '@/client' {\n  interface Acts {\n    /** Puts each book back. */\n";
    assert!(joined.contains(module), "{joined}");
}

#[test]
fn streams_reach_the_page_in_a_map_of_their_own() {
    struct ShelfBooks;

    impl Operation for ShelfBooks {
        const NAME: &'static str = "shelf_books";
        const SUMMARY: &'static str = "Each book as it is put on the shelf.";
    }

    impl Stream for ShelfBooks {
        const NEVER_WAITS: &'static str = "in memory";
        type Input = Option<bool>;
        type Snapshot = Vec<String>;
        type Item = String;
        type Failure = Infallible;

        fn fold(present: &mut Vec<String>, item: String) {
            present.push(item);
        }
    }

    let types = PageTypes::new("ShelfOperations").stream::<ShelfBooks>();
    assert_eq!(types.names(), ["shelf_books"]);
    let text = types.text(COMMAND);
    let row = "export interface ShelfStreams {\n  /** Each book as it is put on the shelf. */\n  \
               shelf_books: { kind: 'stream'; input: boolean | null; snapshot: Array<string>; \
               item: string; code: never };\n}\n";
    assert!(text.contains(row), "{text}");
}
