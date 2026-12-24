use syn::parse_quote;

use super::{Way, failure_codes, spelled};

/// What the author reads, or nothing where the type compiles so far.
fn refusal(way: &Way, item: &syn::Item) -> String {
    spelled(way, item)
        .err()
        .map_or_default(|error| error.to_string())
}

fn says(way: &Way, item: &syn::Item, wanted: &str) {
    let refused = refusal(way, item);
    assert!(refused.contains(wanted), "wanted {wanted}, found {refused}");
}

#[test]
fn an_id_as_text_is_sent_to_a_type_its_way_can_hold() {
    let log = parse_quote!(
        struct Log {
            round_id: String,
        }
    );
    says(
        &Way::Output,
        &log,
        "`#[wire(output)] struct RoundId(String);`",
    );
    says(
        &Way::Input,
        &log,
        "a type to `atlas-contract` that states its limit",
    );
    let ids = parse_quote!(
        struct Log {
            round_ids: Option<Vec<String>>,
        }
    );
    says(&Way::Output, &ids, "[R-NAME-9]");
    let names = parse_quote!(
        struct Log {
            name_by_id: Option<BTreeMap<String, String>>,
        }
    );
    assert_eq!(refusal(&Way::Output, &names), "", "the value is a name");
}

#[test]
fn a_type_without_fields_is_told_to_write_braces() {
    for unit in [
        parse_quote!(
            struct Unit;
        ),
        parse_quote!(
            struct Unit();
        ),
    ] {
        says(&Way::Output, &unit, "write `Unit {}`");
    }
    let pair = parse_quote!(
        struct Pair(u32, u32);
    );
    says(&Way::Output, &pair, "write `Pair { field: … }`");
}

#[test]
fn a_unit_the_wire_does_not_have_is_refused() {
    for (field, instead) in [
        (
            parse_quote!(
                struct Log {
                    waited_seconds: u32,
                }
            ),
            "`Millis`",
        ),
        (
            parse_quote!(
                struct Log {
                    waited_minutes: Option<Count>,
                }
            ),
            "`Millis`",
        ),
        (
            parse_quote!(
                struct Log {
                    size_kb: u32,
                }
            ),
            "`ByteSize`",
        ),
    ] {
        says(&Way::Output, &field, "[R-NAME-12]");
        says(&Way::Output, &field, instead);
    }
    let rows = parse_quote!(
        struct Log {
            opening_hours: Vec<Row>,
            seconds_kept: u32,
        }
    );
    assert_eq!(refusal(&Way::Output, &rows), "");
}

#[test]
fn a_doc_comment_cannot_close_the_comment_the_page_reads() {
    for item in [
        parse_quote! {
            /// Every `src/**/*.ts`.
            struct Log { row: u32 }
        },
        parse_quote! {
            struct Log {
                /// Every `src/**/*.ts`.
                row: u32,
            }
        },
        parse_quote! {
            enum Sent {
                /// Every `src/**/*.ts`.
                Whole,
            }
        },
    ] {
        says(&Way::Output, &item, "`*/`");
    }
}

#[test]
fn a_code_is_a_word_or_what_the_variant_holds_says() {
    let read = |code: syn::Expr| {
        failure_codes::listed(parse_quote! {
            impl FailureCode for LogFailure {
                fn code(&self) -> &'static str {
                    #code
                }
            }
        })
    };
    for known in [
        parse_quote!("log-changed"),
        parse_quote!(match *self {}),
        parse_quote!(match self {
            Self::Vault(refused) => refused.code(),
            Self::Changed | Self::Cut { .. } => "log-changed",
        }),
    ] {
        assert!(read(known).is_ok());
    }
    for unknown in [
        parse_quote!(self.0),
        parse_quote!(match self {
            Self::Changed => CHANGED,
        }),
        parse_quote!(match self {
            Self::Vault(refused) => self.word(refused),
        }),
        parse_quote!(match self {
            Self::Vault(refused, _) => refused.code(),
        }),
        parse_quote!(match self {
            Self::Vault(_) => self.held.code(),
        }),
    ] {
        let refused = read(unknown).expect_err("no code is known beforehand");
        assert!(refused.to_string().starts_with("[R-ERR-2]"), "{refused}");
    }
}
