//! Each rule finds its planted fault, and what is right passes.

use std::collections::BTreeSet;

use crate::app_crate::{self, Lists};
use crate::inputs;
use crate::lines_afterwards;
use crate::machine_reads;
use crate::operations::{self, OperationFile};
use crate::shipped_source::{Module, planted};
use crate::turns;
use crate::{service_crates, waits, wire_types};

const LIST: &str = "ontology_atlas::shelf::operations";
const BOOK: &str = "ontology_atlas::shelf::operations::shelf_book";

const LISTED: &str =
    "act_door::operations! { pub(crate) register for Shelf; fetch shelf_book::ShelfBook; }";

const GOOD: &str = r#"
pub(crate) struct ShelfBook;
impl Operation for ShelfBook {
    const NAME: &'static str = "shelf_book";
    const SUMMARY: &'static str = "The title at one place.";
}
impl Fetch for ShelfBook {}
impl Fetches<ShelfBook> for Shelf {}
"#;

/// What the operation rules say of the shelf with `file` as its book and `more` beside it.
fn found(list: &str, file: &str, more: &[(&str, &str)]) -> Vec<String> {
    let mut modules = planted(LIST, list);
    modules.extend(planted(BOOK, file));
    for (path, text) in more {
        modules.extend(planted(path, text));
    }
    let files = [OperationFile {
        shown: "src/shelf/operations/shelf_book.rs".into(),
        module: BOOK.into(),
    }];
    let kept = BTreeSet::from(["read_shelf_text".to_string()]);
    let mut offences = operations::offences(&files, &modules, &kept).1;
    offences.extend(inputs::offences(&modules));
    offences
}

pub fn only(offences: &[String], wanted: &str) {
    assert!(
        matches!(offences, [one] if one.starts_with(wanted)),
        "wanted only {wanted}, found {offences:#?}"
    );
}

#[test]
fn a_listed_and_well_named_operation_passes() {
    assert_eq!(found(LISTED, GOOD, &[]), Vec::<String>::new());
}

#[test]
fn a_file_no_line_lists_is_named_with_its_line() {
    let line = "[T1] `src/shelf/operations/shelf_book.rs` is not registered: add \
                `fetch shelf_book::ShelfBook;` to `operations.rs`";
    let none = "act_door::operations! { register for Shelf; }";
    only(&found(none, GOOD, &[]), line);
    only(&found("mod shelf_book {}", GOOD, &[]), line);
    let unread = [OperationFile {
        shown: "src/shelf/operations/shelf_book.rs".into(),
        module: BOOK.into(),
    }];
    only(
        &operations::offences(&unread, &planted(LIST, none), &BTreeSet::new()).1,
        line,
    );
}

#[test]
fn a_line_a_merge_brought_back_or_kept_twice_is_named() {
    let with = |more: &str| found(&LISTED.replace(" }", &format!(" {more} }}")), GOOD, &[]);
    only(
        &with("query shelf_row::ShelfRow;"),
        "[T1] `shelf_row::ShelfRow` is listed in `ontology_atlas::shelf::operations` and \
         `operations/shelf_row.rs` is not there: take the line out",
    );
    only(
        &with("fetch shelf_book::ShelfBook;"),
        "[T1] `shelf_book::ShelfBook` is listed twice in `ontology_atlas::shelf::operations`: \
         take one line out",
    );
}

#[test]
fn a_file_may_name_a_generic_operation_and_is_still_one_of_one_kind() {
    let record = GOOD
        .replace("struct ShelfBook;", "type ShelfBook = RecordOf<Book>;")
        .replace("impl Fetch for ShelfBook {}", "");
    assert_eq!(found(LISTED, &record, &[]), Vec::<String>::new());
    only(
        &found(LISTED, &record.replace("RecordOf", "Vec"), &[]),
        "[T3]",
    );
    only(
        &found(
            LISTED,
            &format!("{record}impl Query for ShelfBook {{}}"),
            &[],
        ),
        "[T3]",
    );
}

#[test]
fn a_file_holds_one_operation_of_one_kind() {
    only(&found(LISTED, "struct Helper;", &[]), "[T3]");
    let second = GOOD
        .replace("ShelfBook", "ShelfRow")
        .replace("shelf_book", "shelf_row");
    only(&found(LISTED, &format!("{GOOD}{second}"), &[]), "[T3]");
    only(
        &found(LISTED, &format!("{GOOD}impl Query for ShelfBook {{}}"), &[]),
        "[T3]",
    );
}

#[test]
fn what_is_answered_at_once_names_nothing_that_waits() {
    let as_kind = |kind: &str, more: &str| {
        let list = LISTED.replace("fetch", kind);
        let trait_name = match kind {
            "cue" => "Cue",
            "stream" => "Stream",
            _ => "Query",
        };
        let file = GOOD.replace("impl Fetch for", &format!("impl {trait_name} for"));
        found(&list, &format!("{file}{more}"), &[])
    };
    let writes = "fn keep() { std::fs::write(\"shelf\", \"\"); }";
    for kind in ["query", "cue", "stream"] {
        assert_eq!(as_kind(kind, ""), Vec::<String>::new());
        only(&as_kind(kind, writes), "[T8] `ShelfBook` names `fs`");
        only(
            &as_kind(kind, "use tokio::process::Command;"),
            "[T8] `ShelfBook` names `process`, `tokio`",
        );
    }
    let read = found(LISTED, &format!("{GOOD}{writes}"), &[]);
    assert!(read.is_empty(), "a fetch may: {read:#?}");
    let act = GOOD.replace("impl Fetch for", "impl Act for");
    let act = found(
        &LISTED.replace("fetch", "act"),
        &format!("{act}{writes}"),
        &[],
    );
    assert!(act.is_empty(), "an act may: {act:#?}");
}

#[test]
fn the_reason_a_template_leaves_open_is_written_before_it_passes() {
    let folder =
        source_rules::checkout().join("src-tauri/crates/act-door/tests/operation_templates");
    for template in ["new_query.rs", "new_cue.rs", "new_stream.rs"] {
        let template = std::fs::read_to_string(folder.join(template)).expect("a template");
        let left = "ontology_atlas::shelf::operations::new_one";
        let offences = found(LISTED, GOOD, &[(left, template.as_str())]);
        assert!(
            offences
                .iter()
                .any(|line| line.starts_with("[T8]") && line.contains("NEVER_WAITS")),
            "{offences:#?}"
        );
        let filled = template.replace(operations::UNSAID, "the lamp is a field of the feature");
        let offences = found(LISTED, GOOD, &[(left, &filled)]);
        assert!(
            !offences.iter().any(|line| line.contains("NEVER_WAITS")),
            "{offences:#?}"
        );
    }
}

#[test]
fn a_name_is_one_operations_in_lower_snake_case_with_a_short_summary() {
    let elsewhere = "ontology_atlas::desk::operations::shelf_book";
    let shared = found(LISTED, GOOD, &[(elsewhere, GOOD)]);
    assert!(
        shared
            .iter()
            .any(|line| line.starts_with("[T4] `shelf_book` names an operation in each of")),
        "{shared:#?}"
    );
    let named = |name: &str| found(LISTED, &GOOD.replace("shelf_book", name), &[]);
    assert!(
        named("shelf-book")
            .iter()
            .any(|line| line.starts_with("[T4]"))
    );
    let long = GOOD.replace("The title", &"long ".repeat(32));
    only(
        &found(LISTED, &long, &[]),
        "[T4] the summary of `shelf_book` is",
    );
    let built = GOOD.replace("\"shelf_book\"", "BOOK_NAME");
    only(&found(LISTED, &built, &[]), "[T4]");
}

#[test]
fn a_name_says_what_is_returned_and_is_the_type_and_the_file() {
    let offences = found(LISTED, &GOOD.replace("shelf_book", "get_shelf_book"), &[]);
    for wanted in ["[R-NAME-4]", "[R-NAME-6]", "[R-NAME-16]"] {
        assert!(
            offences.iter().any(|line| line.starts_with(wanted)),
            "{offences:#?}"
        );
    }
    let moved = GOOD
        .replace("ShelfBook", "ReadShelfText")
        .replace("shelf_book", "read_shelf_text");
    let offences = found(LISTED, &moved, &[]);
    assert!(
        !offences.iter().any(|line| line.contains("[R-NAME-4]")),
        "a command that moved keeps its name: {offences:#?}"
    );
    let one_word = found(LISTED, &GOOD.replace("shelf_book", "book"), &[]);
    assert!(one_word.iter().any(|line| line.starts_with("[R-NAME-4]")));
    let outside = GOOD
        .replace("ShelfBook", "ShelfRow")
        .replace("shelf_book", "shelf_row");
    only(
        &found(LISTED, GOOD, &[("ontology_atlas::shelf", &outside)]),
        "[R-NAME-16]",
    );
}

#[test]
fn a_name_typed_by_hand_elsewhere_is_named() {
    for text in [
        "fn ask() { call(\"shelf_book\"); }",
        "fn ask() { log::info!(\"shelf_book\"); }",
    ] {
        only(
            &found(LISTED, GOOD, &[("ontology_atlas::desk", text)]),
            "[T2]",
        );
    }
    let in_words = "fn ask() { say(\"the shelf_book is gone\"); }";
    assert!(found(LISTED, GOOD, &[("ontology_atlas::desk", in_words)]).is_empty());
}

#[test]
fn a_place_that_names_the_features_is_refused_and_what_a_feature_names_is_held_elsewhere() {
    let shell = ("app_shell", "use crate::features::register;");
    only(
        &app("", &[("features", ""), shell]).misplaced,
        "[R11] `ontology_atlas::app_shell` names `features`",
    );
    let feature = ("features::lamp", "use crate::compositions::root;");
    let of_a_feature = app("", &[("features", ""), feature, ("compositions", "")]);
    assert!(of_a_feature.misplaced.is_empty());
}

/// An app crate of a root and the modules given.
fn app(root: &str, modules: &[(&str, &str)]) -> app_crate::AppCrate {
    let mut read: Vec<Module> = planted("ontology_atlas", root);
    for (path, text) in modules {
        read.extend(planted(&format!("ontology_atlas::{path}"), text));
    }
    let crates = ["act_door", "atlas_contract", "machine_facts"].map(String::from);
    app_crate::read(&read, &BTreeSet::from(crates))
}

#[test]
fn a_new_command_fails_and_a_gone_one_lowers_the_list() {
    let handlers = "fn run() { on(tauri::generate_handler![vault::open, app_shell::tray::hide]); }";
    let before = app(handlers, &[("app_shell", "")]).now;
    assert_eq!(before.commands, BTreeSet::from(["open".to_string()]));
    assert!(app_crate::list_offences(&before, &before).is_empty());

    let more = handlers.replace("vault::open", "vault::open, vault::shut");
    let after = app(&more, &[("app_shell", "")]).now;
    only(&app_crate::list_offences(&before, &after), "[T16]");
    only(&app_crate::list_offences(&after, &before), "[R1]");
    let renamed = Lists {
        kept_names: BTreeSet::from(["read_shelf_text".to_string()]),
        ..before.clone()
    };
    only(
        &app_crate::list_offences(&renamed, &before),
        "[R-NAME-4] no command or operation is named read_shelf_text now",
    );
    let after = Lists {
        area_edges: BTreeSet::from(["work-screen -> git-calls".to_string()]),
        ..after
    };
    let lowered = after.shared_with(&before);
    assert_eq!(lowered.area_edges, after.area_edges);
    assert_eq!(Lists::read(&lowered.text("# head\n")), lowered);
    assert!(app_crate::list_offences(&lowered, &before).is_empty());
}

#[test]
fn a_module_beside_the_named_places_is_refused_whatever_it_holds() {
    let places = [
        ("app_shell", ""),
        ("transports", ""),
        ("compositions", ""),
        ("features", ""),
    ];
    assert_eq!(app("", &places).misplaced, Vec::<String>::new());
    for name in ["rooms", "vault", "app_shell_two", "lib"] {
        let mut modules = places.to_vec();
        modules.push((name, "fn a() {}"));
        only(
            &app("", &modules).misplaced,
            &format!("[T20] `{name}` is a module of the app crate beside its named places"),
        );
    }
    let deep = [("compositions", ""), ("compositions::rooms", "")];
    assert!(app("", &deep).misplaced.is_empty());
}

#[test]
fn no_place_names_another_however_it_is_spelled() {
    let root = "pub(crate) use app_shell::scope::{canonical_root, other as renamed};";
    let of = |text: &str| app(root, &[("app_shell", ""), ("compositions", text)]).misplaced;
    for text in [
        "use crate::app_shell::a;",
        "use crate::{act_door::own, app_shell::{a, b}};",
        "fn f() { crate::app_shell::a() }",
        "fn f() { log::info!(\"{}\", crate::app_shell::a()) }",
        "fn f() { super::app_shell::a() }",
        "fn f() { crate::canonical_root() }",
        "use crate::renamed;",
        "#[derive(Serialize)] struct A { #[serde(with = \"crate::app_shell::ms\")] at: u64 }",
        "fn f(a: crate::app_shell::A) {}",
    ] {
        only(
            &of(text),
            "[R11] `ontology_atlas::compositions` names `app_shell`",
        );
    }
    let inner = [
        ("app_shell", ""),
        ("compositions", ""),
        (
            "compositions::log",
            "use super::super::app_shell::a; use super::own;",
        ),
    ];
    only(
        &app(root, &inner).misplaced,
        "[R11] `ontology_atlas::compositions::log` names `app_shell`",
    );
    let other_way = [
        ("app_shell", "use crate::compositions::a;"),
        ("compositions", ""),
    ];
    only(
        &app(root, &other_way).misplaced,
        "[R11] `ontology_atlas::app_shell` names `compositions`",
    );
    let unsaid = "/// See `crate::app_shell`.\nfn f() { app_shell::a(); say(\"crate app_shell\") }";
    assert!(of(unsaid).is_empty());
    // A library with the name of a place here, lent to the others by the root.
    let modules = [("app_shell", ""), ("compositions", "use crate::scope::a;")];
    assert!(
        app("use ::app_shell::scope;", &modules)
            .misplaced
            .is_empty()
    );
    assert_eq!(app("use app_shell::scope;", &modules).misplaced.len(), 1);
}

#[test]
fn a_transport_calls_only_the_dispatcher_and_a_composition_has_no_window() {
    let of = |place: &str, text: &str| app("", &[("app_shell", ""), (place, text)]).misplaced;
    only(&of("transports::page", "use crate::app_shell::a;"), "[T17]");
    only(
        &of("transports::page", "fn f() { machine_facts::load() }"),
        "[T17]",
    );
    let fine = "use act_door::Catalogue; use atlas_contract::FailureClass; use tauri::Runtime;";
    assert!(of("transports::page", fine).is_empty());
    only(&of("compositions::rooms", "use tauri::AppHandle;"), "[T18]");
    only(
        &of("compositions::rooms", "fn f() { tauri_plugin_log::go() }"),
        "[T18]",
    );
    assert!(of("compositions::rooms", "use machine_facts::Load;").is_empty());
}

#[test]
fn a_new_shell_command_is_named_and_a_known_one_passes() {
    let of = |list: &str| {
        let root = format!("fn run() {{ on(tauri::generate_handler![{list}]); }}");
        app(&root, &[("app_shell", ""), ("vault", "")]).now
    };
    let before = of("vault::open, app_shell::tray::hide");
    let more = of("vault::open, app_shell::tray::hide, app_shell::rooms::room_rows");
    only(
        &app_crate::list_offences(&before, &more),
        "[T16] `room_rows` is a new shell command",
    );
    let moved = of("app_shell::vault::open, app_shell::tray::hide");
    let offences = app_crate::list_offences(&before, &moved);
    assert!(
        offences
            .iter()
            .any(|line| line.starts_with("[T16] `open` is a new shell command")),
        "a command cannot leave its list for the shell's: {offences:#?}"
    );
    only(&app_crate::list_offences(&more, &before), "[R1]");
}

#[test]
fn a_name_may_hold_a_number_and_ends_like_no_test_file() {
    let named = |type_name: &str, name: &str| {
        let file = GOOD
            .replace("ShelfBook", type_name)
            .replace("shelf_book", name);
        let mut offences = found(&LISTED.replace("ShelfBook", type_name), &file, &[]);
        offences.retain(|line| !line.starts_with("[R-NAME-16]"));
        offences
    };
    assert_eq!(named("Last7Days", "last_7_days"), Vec::<String>::new());
    only(
        &named("LastWeek", "last_7_days"),
        "[R-NAME-6] `LastWeek::NAME` is `last_7_days`: name the type `Last7Days`",
    );
    only(&named("FailingTests", "failing_tests"), "[T4]");
}

/// The shelf's book with `type Input = A;` and what its file writes of `A`.
fn asking(types: &str) -> String {
    let book = GOOD.replace("for ShelfBook {}", "for ShelfBook { type Input = A; }");
    format!("{book}{types}")
}

const CLOSED: &str =
    "#[derive(Deserialize)] #[serde(rename_all = \"camelCase\", deny_unknown_fields)]";

#[test]
fn an_input_refuses_what_it_does_not_know_at_every_depth() {
    let with = |types: &str| found(LISTED, &asking(types), &[]);
    for fine in [
        "struct A { row: u32 }",
        "struct A {}",
        "#[serde(tag = \"kind\")] enum A { All {}, One { row: u32 }, Held(Row) }",
    ] {
        assert_eq!(with(&format!("{CLOSED} {fine}")), Vec::<String>::new());
    }
    for nothing_to_refuse in [
        "#[derive(Deserialize)] struct A(u32);",
        "#[derive(Deserialize)] enum A { All, One }",
        "#[wire(input)] struct A { row: u32 }",
        "#[atlas_contract::wire(input)] enum A { All {}, One { row: u32 } }",
    ] {
        assert_eq!(with(nothing_to_refuse), Vec::<String>::new());
    }
    for open in [
        "#[derive(Deserialize)] struct A { row: u32 }",
        "#[derive(Deserialize)] struct A {}",
        "#[derive(serde::Deserialize)] #[serde(rename_all = \"camelCase\")] enum A { One { row: u32 } }",
    ] {
        only(&with(open), "[T6] `A`");
    }
    // serde takes any field beside the tag of a variant that has none of its own.
    let bare = format!("{CLOSED} #[serde(tag = \"kind\")] enum A {{ All, One {{ row: u32 }} }}");
    only(&with(&bare), "[T6] `A::All`");

    let nested = asking(&format!("{CLOSED} struct A {{ rows: Vec<Option<Row>> }}"));
    let row = "#[derive(Deserialize)] struct Row { at: u32 }";
    for (line, place) in [
        ("use crate::desk::Row;", "ontology_atlas::desk"),
        ("use another_crate::desk::Row;", "another_crate::desk"),
    ] {
        for nested in [
            &nested,
            &asking("#[wire(input)] struct A { rows: Option<Row> }"),
        ] {
            let offences = found(LISTED, &format!("{line}{nested}"), &[(place, row)]);
            only(&offences, "[T6] `Row`");
        }
    }
}

#[test]
fn an_input_is_judged_wherever_it_is_written() {
    let open = "#[derive(Deserialize)] pub struct A { row: u32 }";
    let brought =
        |line: &str, more: &[(&str, &str)]| found(LISTED, &format!("{line}{}", asking("")), more);
    let desk = ("ontology_atlas::desk", open);
    only(
        &brought("use crate::desk::A;", &[desk]),
        "[T6] `A` of `ontology_atlas::desk`",
    );
    let passed_on = [("ontology_atlas::hall", "pub use crate::desk::A;"), desk];
    only(
        &brought("use crate::hall::A;", &passed_on),
        "[T6] `A` of `ontology_atlas::desk`",
    );
    let elsewhere = [("another_crate::desk", open)];
    only(
        &brought("use another_crate::desk::A;", &elsewhere),
        "[T6] `A` of `another_crate::desk`",
    );
}

#[test]
fn an_input_this_test_cannot_read_is_refused() {
    let unread = "[T6] the input of `ShelfBook` is `A`, which this test cannot read";
    for types in [
        "use outside::A;",
        "struct A; impl<'de> Deserialize<'de> for A {}",
        "#[derive(Serialize)] struct A { row: u32 }",
        "#[wire(output)] struct A { row: u32 }",
        "#[cfg_attr(test, derive(Deserialize))] struct A { row: u32 }",
    ] {
        only(&found(LISTED, &asking(types), &[]), unread);
    }
}

#[test]
fn a_type_no_operation_takes_is_left_as_it_is() {
    let input = asking(&format!(
        "{CLOSED} struct A {{ rows: Vec<Row> }} {CLOSED} struct Row {{ at: u32 }}"
    ));
    let manifest = "#[derive(Deserialize)] struct PackageJson { name: String }";
    let fine = Vec::<String>::new();
    assert_eq!(found(LISTED, &format!("{input}{manifest}"), &[]), fine);
}

#[test]
fn a_type_with_the_name_of_an_inputs_part_is_left_as_it_is() {
    let input = asking(&format!(
        "{CLOSED} struct A {{ rows: Vec<Row> }} {CLOSED} struct Row {{ at: u32 }}"
    ));
    let fine = Vec::<String>::new();
    let of_the_same_name = "#[derive(Deserialize)] struct Row { name: String }";
    let more = [("ontology_atlas::desk", of_the_same_name)];
    assert_eq!(found(LISTED, &input, &more), fine);
}

#[test]
fn a_modules_own_type_hides_one_a_star_brings() {
    let closed = format!("{CLOSED} pub struct Row {{ at: u32 }}");
    let open = "#[derive(Deserialize)] pub struct Row { at: u32 }";
    let own = |row: &str, desks: &str| {
        let input = asking(&format!("{CLOSED} struct A {{ rows: Vec<Row> }} {row}"));
        let more = [("ontology_atlas::desk", desks)];
        found(LISTED, &format!("use crate::desk::*;{input}"), &more)
    };
    only(&own(open, &closed), "[T6] `Row` of `");
    assert_eq!(own(&closed, open), Vec::<String>::new());
}

#[test]
fn an_input_has_no_field_that_says_who_calls() {
    for field in ["caller: u32", "#[serde(rename = \"caller\")] by: u32"] {
        let input = asking(&format!("{CLOSED} struct A {{ {field} }}"));
        only(&found(LISTED, &input, &[]), "[I3] `A`");
    }
    let of_the_wire = asking("#[wire(input)] struct A { caller: u32 }");
    only(&found(LISTED, &of_the_wire, &[]), "[I3] `A`");
}

#[test]
fn a_type_crosses_by_the_attribute_or_stands_on_the_list_that_shrinks() {
    let list =
        "atlas_contract::spelled_before_the_rules!(input: a::Asked, B; output: super::Row,);";
    let (names, unread) = wire_types::before_the_rules(&planted(BOOK, list));
    assert_eq!(unread, Vec::<String>::new());
    assert_eq!(
        names,
        BTreeSet::from(
            [
                "shelf::operations::Row",
                "shelf::operations::shelf_book::B",
                "shelf::operations::shelf_book::a::Asked",
            ]
            .map(String::from)
        ),
        "a second type of the same name is another one"
    );
    let (_, unread) =
        wire_types::before_the_rules(&planted(BOOK, &list.replace("input:", "input")));
    only(&unread, "[R-SER-1] `spelled_before_the_rules!`");

    let of = |names: &[&str]| Lists {
        spelled_before_the_rules: names.iter().map(ToString::to_string).collect(),
        ..Lists::default()
    };
    let (two, one) = (of(&["Asked", "Row"]), of(&["Asked"]));
    only(
        &app_crate::list_offences(&one, &two),
        "[R-SER-1] `Row` is new",
    );
    only(&app_crate::list_offences(&two, &one), "[R-SER-1] no longer");
    assert_eq!(two.shared_with(&one), one);
    assert_eq!(Lists::read(&two.text("# head\n")), two);

    for by_hand in [
        "impl WireOutput for Row {}",
        "impl atlas_contract::WireInput for super::Row {}",
        "fn hidden() { impl Definite for Row {} }",
    ] {
        only(
            &wire_types::offences(&planted(BOOK, by_hand)),
            "[R-SER-1] `Row` implements",
        );
    }
    for (hidden, wanted) in [
        (
            "use atlas_contract::{Reading, WireOutput as W}; impl W for Row {}",
            "[R-SER-1] `WireOutput` goes by the name `W`",
        ),
        (
            "macro_rules! cross { ($row:ty) => { impl $crate::WireOutput for $row {} } }",
            "[R-SER-1] a macro implements `WireOutput`",
        ),
        (
            "cross! { impl Definite for Row {} }",
            "[R-SER-1] a macro implements `Definite`",
        ),
    ] {
        only(&wire_types::offences(&planted(BOOK, hidden)), wanted);
    }
    let bound =
        "fn told<T: WireOutput>(row: T) {} const _: () = { told::<Row>(row!(WireOutput)) };";
    assert!(wire_types::offences(&planted(BOOK, bound)).is_empty());
    for by_hand in ["impl WireOutput for Row {}", "use a::Definite as D;"] {
        for place in [
            "atlas_contract::wire",
            "granted_vault::asked_vault",
            "agents_at_work::asked_repository",
        ] {
            assert!(wire_types::offences(&planted(place, by_hand)).is_empty());
        }
        let another = wire_types::offences(&planted("granted_vault::grants", by_hand));
        assert_eq!(another.len(), 1, "{another:?}");
    }
}

#[test]
fn only_the_act_decided_for_it_may_have_its_line_afterwards() {
    let of = |path: &str, declaration: &str| {
        let declares = format!(
            "impl Performs<NoteAdd> for Notes {{ const {declaration}: Option<Effect> = Some(add); }}"
        );
        lines_afterwards::offences(&planted(path, &declares)).len()
    };
    let clears = "build_output_clearing::operations::build_output_clear";
    let answers = "ontology_atlas::compositions::task_asks::operations::task_ask_answer";
    let stops = "ontology_atlas::compositions::task_asks::operations::talk_stop";
    let sends = "ontology_atlas::compositions::task_asks::operations::talk_send";
    let stops_the_hand = "mac_hand::operations::hand_stop";
    let turns_the_hand_off = "mac_hand::operations::hand_turn_off";
    let asks_for_each_app_again = "mac_hand::operations::hand_every_app_off";
    let allows_every_app = "mac_hand::operations::hand_every_app_on";
    let turns_the_hand_on = "mac_hand::operations::hand_turn_on";
    let lets_the_hand_go_on = "mac_hand::operations::hand_go_on";
    let adds = "ontology_atlas::notes::operations::note_add";
    for (path, remakes, takes_away, needs_no_log) in [
        (clears, 0, 1, 1),
        (answers, 1, 0, 1),
        (stops, 1, 0, 1),
        (sends, 1, 1, 1),
        (stops_the_hand, 1, 1, 0),
        (turns_the_hand_off, 1, 1, 0),
        (asks_for_each_app_again, 1, 1, 0),
        (allows_every_app, 1, 1, 1),
        (turns_the_hand_on, 1, 1, 1),
        (lets_the_hand_go_on, 1, 1, 1),
        (adds, 1, 1, 1),
    ] {
        assert_eq!(of(path, "REMOVES_REMADE"), remakes, "{path}");
        assert_eq!(of(path, "ONLY_TAKES_AWAY"), takes_away, "{path}");
        assert_eq!(of(path, "NEEDS_NO_LOG"), needs_no_log, "{path}");
    }
}

#[test]
fn only_the_act_decided_for_it_moves_a_branch_by_a_rule() {
    let of = |path: &str| {
        let declares = "impl Performs<X> for Y { const ONLY_MOVES_A_BRANCH_FORWARD: bool = true; }";
        lines_afterwards::offences(&planted(path, declares)).len()
    };
    assert_eq!(of("git_auto_pull::operations::main_forward"), 0);
    assert_eq!(of("branch_acts::operations::branch_merge"), 1);
}

#[test]
fn a_turn_is_taken_by_a_command_off_the_async_threads_and_nowhere_else() {
    let of = |path: &str, text: &str| turns::offences(&planted(path, text)).len();
    let command = |body: &str| format!("#[tauri::command] async fn git_pull() {{ {body} }}");
    let waits = "Turns::of_the_app().wait([claim])";
    let blocking = format!("run_blocking(move || {{ let turn = {waits}?; pull(&turn) }}).await");
    let git = "ontology_atlas::git::commands";
    assert_eq!(of(git, &command(&blocking)), 0);
    let shared = format!(
        "{} async fn in_turn() {{ {blocking} }}",
        command("in_turn().await")
    );
    assert_eq!(of(git, &shared), 0);
    assert_eq!(
        of(
            "ontology_atlas::app_shell::act_door",
            &format!("fn of() {{ {waits} }}")
        ),
        0
    );
    for refused in [
        command(waits),
        format!("fn helper() {{ {blocking} }}"),
        format!("{} fn helper() {{ {waits} }}", command(&blocking)),
        command("log!(Turns::of_the_app())"),
        command("run_blocking(|| Turns::shared_with_nobody().wait([claim]))"),
        "use act_door::Turns as Table;".to_owned(),
    ] {
        assert_eq!(of(git, &refused), 1, "{refused}");
    }
}

#[test]
fn nothing_but_a_turn_says_that_it_may_change_a_repository() {
    let of = |path: &str, text: &str| turns::second_rights(&planted(path, text)).len();
    let given = "use hardened_git::MayChange; impl MayChange for Turn {}";
    assert_eq!(of("act_door::turns", given), 0);
    for refused in [
        "struct Me; impl hardened_git::MayChange for Me {}",
        "use hardened_git::*; impl MayChange for Me {}",
        "use hardened_git::MayChange as Mine; impl Mine for Me {}",
    ] {
        assert_eq!(of("started_work::making", refused), 1, "{refused}");
    }
}

#[test]
fn a_process_listed_or_signalled_outside_its_crate_is_named_on_every_system() {
    let of = |path: &str, text: &str| machine_reads::offences(&planted(path, text));
    for (text, rule) in [
        ("fn f(p: i32) { unsafe { libc::kill(p, 9) } }", "[R-LIFE-6]"),
        ("use libc::kill; fn f(p: i32) { kill(p, 9) }", "[R-LIFE-6]"),
        (
            "fn f(p: Pid) { rustix::process::kill_process(p, T) }",
            "[R-LIFE-6]",
        ),
        (
            "use rustix::process::pidfd_send_signal as send;",
            "[R-LIFE-6]",
        ),
        (
            "#[cfg(windows)] fn f(h: H) { unsafe { TerminateProcess(h, 1) } }",
            "[R-LIFE-6]",
        ),
        ("fn f() { Command::new(\"/bin/kill\"); }", "[R-LIFE-6]"),
        (
            "const END: &str = \"/bin/kill\"; fn f() { Command::new(END); }",
            "[R-LIFE-6]",
        ),
        ("const END: &str = \"taskkill\";", "[R-LIFE-6]"),
        ("fn f() { unsafe { libc::proc_listallpids(b, n) } }", "[R4]"),
        ("#[cfg(windows)] use W::CreateToolhelp32Snapshot;", "[R4]"),
        (
            "#[cfg(target_os = \"linux\")] fn f() { std::fs::read_dir(\"/proc\") }",
            "[R4]",
        ),
        ("fn f() { Path::new(\"/proc\").read_dir() }", "[R4]"),
        ("fn f(p: u32) { read(format!(\"/proc/{p}/stat\")) }", "[R4]"),
        ("fn f() { Command::new(\"ps\"); }", "[R4]"),
    ] {
        only(&of("ontology_atlas::shelf", text), rule);
        assert_eq!(of("machine_calls::linux", text), Vec::<String>::new());
    }
    let allowed = "fn f(k: ProcessKey, c: &mut Child) {
        k.signal(Signal::KILL);
        c.kill();
        std::fs::read_link(\"/proc/self/exe\");
        let refused = [\"/proc\", \"/sys\"];
        say(\"kill\");
    }";
    assert_eq!(of("ontology_atlas::shelf", allowed), Vec::<String>::new());
}

#[test]
fn a_new_read_of_a_fact_another_module_reads_is_named_and_a_gone_one_lowers_the_list() {
    let reads = |text: &str| {
        let modules = planted("ontology_atlas::shelf", text);
        Lists {
            unowned_reads: machine_reads::unowned_reads(&modules),
            ..Lists::default()
        }
    };
    let none = Lists::default();
    for (text, kind) in [
        ("fn f() { KernelProcesses.own() }", "process listing"),
        (
            "fn f(s: S) { machine_facts::with_folders(&s) }",
            "process listing",
        ),
        ("fn f(s: S) { listed_processes(&s) }", "process listing"),
        (
            "fn f() { git(&[\"status\", \"--porcelain=v2\"]) }",
            "git status",
        ),
        ("fn f() { git(PORCELAIN_STATUS) }", "git status"),
        (
            "fn f(home: &Path) { home.join(\"projects\") }",
            "session files",
        ),
        (
            "fn f(home: &Path) { home.join(\"sessions\") }",
            "session files",
        ),
        (
            "fn f(user: &Path) { user.join(\".claude/projects\") }",
            "session files",
        ),
        (
            "fn f(user: &Path) { user.join(\".codex\").join(\"sessions\") }",
            "session files",
        ),
        (
            "fn f(user: &Path) { user.join(\".config/claude\").join(\"projects\") }",
            "session files",
        ),
    ] {
        let now = reads(text);
        let rose = format!(
            "[R4] files that run a process listing, `git status` or a session-file read outside \
             their fact owner: 0 listed, 1 now: `{kind}: ontology_atlas::shelf` is new"
        );
        only(&app_crate::list_offences(&none, &now), &rose);
        assert_eq!(app_crate::list_offences(&now, &now), Vec::<String>::new());
        only(
            &app_crate::list_offences(&now, &none),
            "[R4] no longer read:",
        );
    }
    for elsewhere in [
        "fn f() { say(\"status\"); open(\"projects\") }",
        "fn f(data: &Path) { data.join(\"undo\").join(\"sessions\") }",
        "fn f(data: &Path) { data.join(\"undo/sessions\") }",
        "use crate::board::agent_processes::{self, AgentTool};",
    ] {
        assert!(reads(elsewhere).unowned_reads.is_empty(), "{elsewhere}");
    }
}

#[test]
fn a_fact_owner_reads_its_own_fact_and_no_other() {
    let reads =
        |path: &str, text: &str| machine_reads::unowned_reads(&planted(path, text)).into_iter();
    let lists = "fn f() { KernelProcesses.own() }";
    assert_eq!(reads("machine_facts::processes", lists).count(), 0);
    assert_eq!(
        reads(
            "machine_facts::processes",
            "fn f() { git(PORCELAIN_STATUS) }"
        )
        .count(),
        1
    );
}

#[test]
fn a_new_lock_thread_or_endless_queue_of_the_app_is_named_and_a_gone_one_lowers_the_list() {
    let of = |text: &str| Lists {
        waits: waits::left(&planted("ontology_atlas::shelf", text), &[]),
        ..Lists::default()
    };
    let none = Lists::default();
    for (text, line) in [
        (
            "static HELD: Mutex<Option<u8>> = Mutex::new(None);",
            "static lock: ontology_atlas::shelf::HELD",
        ),
        (
            "fn f() { static ONE: OnceLock<RwLock<u8>> = OnceLock::new(); }",
            "static lock: ontology_atlas::shelf::ONE",
        ),
        (
            "static BOOK: Book = Book::new(); struct Book { rows: std::sync::Mutex<u8> }",
            "static lock: ontology_atlas::shelf::BOOK",
        ),
        (
            "use std::thread::spawn; fn f() { spawn(|| ()); }",
            "thread start: ontology_atlas::shelf #1",
        ),
        (
            "use std::{thread::{self as threads}, fs}; fn f() { threads::spawn(|| ()); }",
            "thread start: ontology_atlas::shelf #1",
        ),
        (
            "fn f() { std::thread::spawn(|| ()); }",
            "thread start: ontology_atlas::shelf #1",
        ),
        (
            "fn f() { thread::Builder::new().spawn(|| ()) }",
            "thread start: ontology_atlas::shelf #1",
        ),
        (
            "fn f() { let (a, b) = mpsc::channel(); }",
            "queue without a bound: ontology_atlas::shelf #1",
        ),
        (
            "fn f() { let (a, b) = tokio::sync::mpsc::unbounded_channel(); }",
            "queue without a bound: ontology_atlas::shelf #1",
        ),
    ] {
        let now = of(text);
        let rose = format!(
            "[R8] static locks, thread starts and queues without a bound rose from 0 to 1: \
             `{line}` is new"
        );
        only(&app_crate::list_offences(&none, &now), &rose);
        assert_eq!(app_crate::list_offences(&now, &now), Vec::<String>::new());
        only(&app_crate::list_offences(&now, &none), "[R8] gone from");
    }
    let two = of("fn f() { std::thread::spawn(a); std::thread::spawn(b); }");
    let one = of("fn f() { std::thread::spawn(a); }");
    only(&app_crate::list_offences(&one, &two), "[R8] static locks");
    assert_eq!(two.shared_with(&one), one, "one gone leaves the other");
    let allowed = "static PAGE: OnceLock<u64> = OnceLock::new();
        fn f(app: App) {
            let (a, b) = oneshot::channel();
            let (c, d) = mpsc::channel(4);
            WebviewWindow::Builder::new(app);
            spawn(a);
        }
        use tokio::spawn;
        static BOOK: Book = Book::new();
        struct Book { rows: Vec<u8> }";
    assert_eq!(of(allowed), none);
}

#[test]
fn a_service_crate_that_is_open_or_may_be_unsafe_is_named() {
    const CLOSED: &str = "#![forbid(unsafe_code)]\n#![deny(unreachable_pub)]\n";
    let of = |lib: &str| service_crates::surface_offences("desk-facts", lib);
    let closed = format!("{CLOSED}mod desk;\npub use desk::{{Desk, Chair}};");
    assert_eq!(of(&closed), Vec::<String>::new());
    for (lib, wanted) in [
        ("#![deny(unreachable_pub)]".to_string(), "[R-LINT-6] crate"),
        ("#![forbid(unsafe_code)]".to_string(), "[T19] `desk-facts`"),
        (format!("{CLOSED}pub mod desk;"), "[T19] `desk-facts`"),
        (format!("{CLOSED}pub use desk::*;"), "[T19] `desk-facts`"),
        (
            format!("{CLOSED}pub use desk::{{chair::*, Desk}};"),
            "[T19] `desk-facts`",
        ),
    ] {
        only(&of(&lib), wanted);
    }
}

#[test]
fn a_limit_without_its_budget_is_named() {
    let of = service_crates::limit_offences;
    for cited in [
        "const SHARED: Duration = secs(1); // Q3",
        "pub(crate) const LINKS: usize = 64; // not a budget: it ends a loop",
        "const LONG: Duration =\n    Duration::from_secs(1); // Q40",
    ] {
        assert_eq!(of(cited), Vec::<String>::new(), "{cited}");
    }
    for bare in [
        "const SHARED: Duration = secs(1);",
        "const SHARED: Duration = secs(1); // Quick",
        "const SHARED: Duration = secs(1); // not a budget: ",
        "const SHARED: Duration = secs(1);\n\nconst REST: u8 = 1; // Q3",
        "const SHARED: Duration = secs(1);\nconst REST: u8 = 1; // Q3",
    ] {
        only(&of(bare), "[R-NAME-18] limit `SHARED` cites no budget");
    }
}

#[test]
fn a_port_named_for_the_pattern_or_faked_twice_is_named() {
    let of = |text: &str| service_crates::port_name_offences(&planted("desk::ports", text));
    only(
        &of("pub trait ClockPort {}"),
        "[R-NAME-10] trait `ClockPort`: name the need, `Clock`",
    );
    only(&of("trait ClockImpl {}"), "[R-NAME-10]");
    assert_eq!(
        of("pub trait Clock {} trait Export {}"),
        Vec::<String>::new()
    );

    // Spelled in two parts, or this file would be one that fakes the port.
    let fake = &format!("impl {} for FakeProcesses {{}}", "Processes");
    only(
        &service_crates::fake_offences("crates/work-screen/src/work_status/x_tests.rs", fake),
        "[R-TEST-4] `FakeProcesses` in `crates/work-screen/src/work_status/x_tests.rs`",
    );
    let home = "crates/machine-calls/src/scripted.rs";
    assert_eq!(
        service_crates::fake_offences(home, fake),
        Vec::<String>::new()
    );
}

#[test]
fn a_second_owner_of_this_computer_is_named() {
    let of = |path: &str| {
        let text = "fn f(on: &Handle) { MachineFacts::of_this_computer(on); }";
        machine_reads::offences(&planted(path, text))
    };
    only(
        &of("ontology_atlas::shelf"),
        "[I1] `ontology_atlas::shelf` starts",
    );
    assert_eq!(of("agents_at_work::running"), Vec::<String>::new());
}
