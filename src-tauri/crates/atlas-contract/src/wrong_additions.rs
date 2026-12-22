//! What must not compile, each beside a twin that differs in its last line alone and does. The
//! error codes are read only under `RUSTC_BOOTSTRAP=1`, as CI and `checks:changed` run these;
//! without it any error passes, such as a renamed field.

/// ```
/// let mint = act_door::PageMint::take().unwrap();
/// let caller: act_door::Caller = mint.caller();
/// ```
/// ```compile_fail,E0451
/// let mint = act_door::PageMint::take().unwrap();
/// let caller: act_door::Caller = act_door::Caller { kind: panic!() };
/// ```
struct CallerWithoutAMint;

/// ```
/// let kind: String = serde_json::from_str("\"person\"").unwrap();
/// ```
/// ```compile_fail,E0277
/// let kind: act_door::Caller = serde_json::from_str("\"person\"").unwrap();
/// ```
struct CallerReadFromARequest;

/// ```
/// # use atlas_contract::{Answers, FailureCode, Fetch, Fetches, Operation, Query};
/// # #[derive(serde::Deserialize)]
/// # struct NoInput {}
/// # struct Refused;
/// # impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } }
/// # struct ShelfBook;
/// # impl Operation for ShelfBook { const NAME: &'static str = "shelf_book"; }
/// # impl Query for ShelfBook { type Input = NoInput; type Output = (); type Failure = Refused; }
/// # struct ShelfText;
/// # impl Operation for ShelfText { const NAME: &'static str = "shelf_text"; }
/// # impl Fetch for ShelfText { type Input = NoInput; type Output = (); type Failure = Refused; }
/// # struct Kitchen;
/// # struct Shelf;
/// # impl Answers<ShelfBook> for Shelf { fn answer(&self, _: NoInput) -> Result<(), Refused> { Ok(()) } }
/// # impl Fetches<ShelfText> for Shelf { fn fetch(&self, _: NoInput) -> Result<(), Refused> { Ok(()) } }
/// act_door::CatalogueBuilder::default().query::<ShelfBook>(Shelf);
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::{Answers, FailureCode, Fetch, Fetches, Operation, Query};
/// # #[derive(serde::Deserialize)]
/// # struct NoInput {}
/// # struct Refused;
/// # impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } }
/// # struct ShelfBook;
/// # impl Operation for ShelfBook { const NAME: &'static str = "shelf_book"; }
/// # impl Query for ShelfBook { type Input = NoInput; type Output = (); type Failure = Refused; }
/// # struct ShelfText;
/// # impl Operation for ShelfText { const NAME: &'static str = "shelf_text"; }
/// # impl Fetch for ShelfText { type Input = NoInput; type Output = (); type Failure = Refused; }
/// # struct Kitchen;
/// # struct Shelf;
/// # impl Answers<ShelfBook> for Shelf { fn answer(&self, _: NoInput) -> Result<(), Refused> { Ok(()) } }
/// # impl Fetches<ShelfText> for Shelf { fn fetch(&self, _: NoInput) -> Result<(), Refused> { Ok(()) } }
/// act_door::CatalogueBuilder::default().query::<ShelfBook>(Kitchen);
/// ```
struct OperationListedWithTheWrongOwner;

/// ```
/// # use atlas_contract::{Answers, FailureCode, Fetch, Fetches, Operation, Query};
/// # #[derive(serde::Deserialize)]
/// # struct NoInput {}
/// # struct Refused;
/// # impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } }
/// # struct ShelfBook;
/// # impl Operation for ShelfBook { const NAME: &'static str = "shelf_book"; }
/// # impl Query for ShelfBook { type Input = NoInput; type Output = (); type Failure = Refused; }
/// # struct ShelfText;
/// # impl Operation for ShelfText { const NAME: &'static str = "shelf_text"; }
/// # impl Fetch for ShelfText { type Input = NoInput; type Output = (); type Failure = Refused; }
/// # struct Kitchen;
/// # struct Shelf;
/// # impl Answers<ShelfBook> for Shelf { fn answer(&self, _: NoInput) -> Result<(), Refused> { Ok(()) } }
/// # impl Fetches<ShelfText> for Shelf { fn fetch(&self, _: NoInput) -> Result<(), Refused> { Ok(()) } }
/// act_door::CatalogueBuilder::default().fetch::<ShelfText>(Shelf);
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::{Answers, FailureCode, Fetch, Fetches, Operation, Query};
/// # #[derive(serde::Deserialize)]
/// # struct NoInput {}
/// # struct Refused;
/// # impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } }
/// # struct ShelfBook;
/// # impl Operation for ShelfBook { const NAME: &'static str = "shelf_book"; }
/// # impl Query for ShelfBook { type Input = NoInput; type Output = (); type Failure = Refused; }
/// # struct ShelfText;
/// # impl Operation for ShelfText { const NAME: &'static str = "shelf_text"; }
/// # impl Fetch for ShelfText { type Input = NoInput; type Output = (); type Failure = Refused; }
/// # struct Kitchen;
/// # struct Shelf;
/// # impl Answers<ShelfBook> for Shelf { fn answer(&self, _: NoInput) -> Result<(), Refused> { Ok(()) } }
/// # impl Fetches<ShelfText> for Shelf { fn fetch(&self, _: NoInput) -> Result<(), Refused> { Ok(()) } }
/// act_door::CatalogueBuilder::default().fetch::<ShelfBook>(Shelf);
/// ```
struct QueryListedAsAFetch;

/// ```
/// # use atlas_contract::{FailureCode, Operation, Query};
/// # #[derive(serde::Deserialize)]
/// # struct NoInput {}
/// # struct Refused;
/// # impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } }
/// # struct ShelfBook;
/// # impl Operation for ShelfBook { const NAME: &'static str = "shelf_book"; }
/// impl Query for ShelfBook { type Input = NoInput; type Output = (); type Failure = Refused; }
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::{FailureCode, Operation, Query};
/// # #[derive(serde::Deserialize)]
/// # struct NoInput {}
/// # struct Refused;
/// # impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } }
/// # struct ShelfBook;
/// # impl Operation for ShelfBook { const NAME: &'static str = "shelf_book"; }
/// impl Query for ShelfBook { type Input = NoInput; type Output = (); type Failure = String; }
/// ```
struct FailureWithNoCode;
