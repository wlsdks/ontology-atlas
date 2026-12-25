//! What must not compile, each beside a twin that differs in its last line alone and does. The
//! error codes are read only under `RUSTC_BOOTSTRAP=1`, as CI and `checks:changed` run these;
//! without it any error passes, such as a renamed field.

/// ```
/// let mint = act_door::PageMint::take().unwrap();
/// let caller: act_door::Caller = mint.caller();
/// ```
/// ```compile_fail,E0451
/// let mint = act_door::PageMint::take().unwrap();
/// let caller: act_door::Caller = act_door::Caller { kind: panic!(), request: panic!() };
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
/// # use atlas_contract::{Answers, Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Query};
/// # use std::time::Duration;
/// # #[atlas_contract::wire(input)]
/// # struct NoInput {}
/// # struct Refused;
/// # #[atlas_contract::lists_codes] impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } fn class(&self) -> FailureClass { FailureClass::Invalid } }
/// # struct ShelfBook;
/// # impl Operation for ShelfBook { const NAME: &'static str = "shelf_book"; const SUMMARY: &'static str = "A title."; }
/// # impl Query for ShelfBook { const NEVER_WAITS: &'static str = "in memory"; type Input = NoInput; type Output = bool; type Failure = Refused; }
/// # struct ShelfText;
/// # impl Operation for ShelfText { const NAME: &'static str = "shelf_text"; const SUMMARY: &'static str = "A text."; }
/// # impl Fetch for ShelfText { const DEADLINE: Duration = Duration::from_secs(1); type Input = NoInput; type Output = bool; type Failure = Refused; }
/// # struct Kitchen;
/// # struct Shelf;
/// # impl Answers<ShelfBook> for Shelf { fn answer(&self, _: NoInput) -> Result<bool, Refused> { Ok(true) } }
/// # impl Fetches<ShelfText> for Shelf { fn fetch(&self, _: NoInput, _: &Budget) -> Result<bool, Halt<Refused>> { Ok(true) } }
/// act_door::CatalogueBuilder::default().query::<ShelfBook>(Shelf);
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::{Answers, Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Query};
/// # use std::time::Duration;
/// # #[atlas_contract::wire(input)]
/// # struct NoInput {}
/// # struct Refused;
/// # #[atlas_contract::lists_codes] impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } fn class(&self) -> FailureClass { FailureClass::Invalid } }
/// # struct ShelfBook;
/// # impl Operation for ShelfBook { const NAME: &'static str = "shelf_book"; const SUMMARY: &'static str = "A title."; }
/// # impl Query for ShelfBook { const NEVER_WAITS: &'static str = "in memory"; type Input = NoInput; type Output = bool; type Failure = Refused; }
/// # struct ShelfText;
/// # impl Operation for ShelfText { const NAME: &'static str = "shelf_text"; const SUMMARY: &'static str = "A text."; }
/// # impl Fetch for ShelfText { const DEADLINE: Duration = Duration::from_secs(1); type Input = NoInput; type Output = bool; type Failure = Refused; }
/// # struct Kitchen;
/// # struct Shelf;
/// # impl Answers<ShelfBook> for Shelf { fn answer(&self, _: NoInput) -> Result<bool, Refused> { Ok(true) } }
/// # impl Fetches<ShelfText> for Shelf { fn fetch(&self, _: NoInput, _: &Budget) -> Result<bool, Halt<Refused>> { Ok(true) } }
/// act_door::CatalogueBuilder::default().query::<ShelfBook>(Kitchen);
/// ```
struct OperationListedWithTheWrongOwner;

/// ```
/// # use atlas_contract::{Answers, Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Query};
/// # use std::time::Duration;
/// # #[atlas_contract::wire(input)]
/// # struct NoInput {}
/// # struct Refused;
/// # #[atlas_contract::lists_codes] impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } fn class(&self) -> FailureClass { FailureClass::Invalid } }
/// # struct ShelfBook;
/// # impl Operation for ShelfBook { const NAME: &'static str = "shelf_book"; const SUMMARY: &'static str = "A title."; }
/// # impl Query for ShelfBook { const NEVER_WAITS: &'static str = "in memory"; type Input = NoInput; type Output = bool; type Failure = Refused; }
/// # struct ShelfText;
/// # impl Operation for ShelfText { const NAME: &'static str = "shelf_text"; const SUMMARY: &'static str = "A text."; }
/// # impl Fetch for ShelfText { const DEADLINE: Duration = Duration::from_secs(1); type Input = NoInput; type Output = bool; type Failure = Refused; }
/// # struct Kitchen;
/// # struct Shelf;
/// # impl Answers<ShelfBook> for Shelf { fn answer(&self, _: NoInput) -> Result<bool, Refused> { Ok(true) } }
/// # impl Fetches<ShelfText> for Shelf { fn fetch(&self, _: NoInput, _: &Budget) -> Result<bool, Halt<Refused>> { Ok(true) } }
/// act_door::CatalogueBuilder::default().fetch::<ShelfText>(Shelf);
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::{Answers, Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Query};
/// # use std::time::Duration;
/// # #[atlas_contract::wire(input)]
/// # struct NoInput {}
/// # struct Refused;
/// # #[atlas_contract::lists_codes] impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } fn class(&self) -> FailureClass { FailureClass::Invalid } }
/// # struct ShelfBook;
/// # impl Operation for ShelfBook { const NAME: &'static str = "shelf_book"; const SUMMARY: &'static str = "A title."; }
/// # impl Query for ShelfBook { const NEVER_WAITS: &'static str = "in memory"; type Input = NoInput; type Output = bool; type Failure = Refused; }
/// # struct ShelfText;
/// # impl Operation for ShelfText { const NAME: &'static str = "shelf_text"; const SUMMARY: &'static str = "A text."; }
/// # impl Fetch for ShelfText { const DEADLINE: Duration = Duration::from_secs(1); type Input = NoInput; type Output = bool; type Failure = Refused; }
/// # struct Kitchen;
/// # struct Shelf;
/// # impl Answers<ShelfBook> for Shelf { fn answer(&self, _: NoInput) -> Result<bool, Refused> { Ok(true) } }
/// # impl Fetches<ShelfText> for Shelf { fn fetch(&self, _: NoInput, _: &Budget) -> Result<bool, Halt<Refused>> { Ok(true) } }
/// act_door::CatalogueBuilder::default().fetch::<ShelfBook>(Shelf);
/// ```
struct QueryListedAsAFetch;

/// ```
/// # use atlas_contract::{FailureClass, FailureCode, Operation, Query};
/// # #[atlas_contract::wire(input)]
/// # struct NoInput {}
/// # struct Refused;
/// # #[atlas_contract::lists_codes] impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } fn class(&self) -> FailureClass { FailureClass::Invalid } }
/// # struct ShelfBook;
/// # impl Operation for ShelfBook { const NAME: &'static str = "shelf_book"; const SUMMARY: &'static str = "A title."; }
/// impl Query for ShelfBook { const NEVER_WAITS: &'static str = "in memory"; type Input = NoInput; type Output = bool; type Failure = Refused; }
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::{FailureClass, FailureCode, Operation, Query};
/// # #[atlas_contract::wire(input)]
/// # struct NoInput {}
/// # struct Refused;
/// # #[atlas_contract::lists_codes] impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } fn class(&self) -> FailureClass { FailureClass::Invalid } }
/// # struct ShelfBook;
/// # impl Operation for ShelfBook { const NAME: &'static str = "shelf_book"; const SUMMARY: &'static str = "A title."; }
/// impl Query for ShelfBook { const NEVER_WAITS: &'static str = "in memory"; type Input = NoInput; type Output = bool; type Failure = String; }
/// ```
struct FailureWithNoCode;

/// ```
/// # use atlas_contract::{FailureClass, FailureCode};
/// # struct Refused;
/// #[atlas_contract::lists_codes] impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } fn class(&self) -> FailureClass { FailureClass::Invalid } }
/// ```
/// ```compile_fail,E0046
/// # use atlas_contract::{FailureClass, FailureCode};
/// # struct Refused;
/// #[atlas_contract::lists_codes] impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } }
/// ```
struct FailureWithNoClass;

/// ```
/// # use atlas_contract::{FailureClass, FailureCode};
/// # struct Refused;
/// #[atlas_contract::lists_codes]
/// impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } fn class(&self) -> FailureClass { FailureClass::Invalid } }
/// ```
/// ```compile_fail,E0046
/// # use atlas_contract::{FailureClass, FailureCode};
/// # struct Refused;
/// impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } fn class(&self) -> FailureClass { FailureClass::Invalid } }
/// ```
struct FailureThatListsNoCodes;

/// ```
/// # use atlas_contract::{FailureClass, FailureCode, Fetch, Operation};
/// # use std::time::Duration;
/// # #[atlas_contract::wire(input)]
/// # struct NoInput {}
/// # struct Refused;
/// # #[atlas_contract::lists_codes] impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } fn class(&self) -> FailureClass { FailureClass::Invalid } }
/// # struct ShelfText;
/// # impl Operation for ShelfText { const NAME: &'static str = "shelf_text"; const SUMMARY: &'static str = "A text."; }
/// impl Fetch for ShelfText { const DEADLINE: Duration = Duration::from_secs(1); type Input = NoInput; type Output = bool; type Failure = Refused; }
/// ```
/// ```compile_fail,E0046
/// # use atlas_contract::{FailureClass, FailureCode, Fetch, Operation};
/// # use std::time::Duration;
/// # #[atlas_contract::wire(input)]
/// # struct NoInput {}
/// # struct Refused;
/// # #[atlas_contract::lists_codes] impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } fn class(&self) -> FailureClass { FailureClass::Invalid } }
/// # struct ShelfText;
/// # impl Operation for ShelfText { const NAME: &'static str = "shelf_text"; const SUMMARY: &'static str = "A text."; }
/// impl Fetch for ShelfText { type Input = NoInput; type Output = bool; type Failure = Refused; }
/// ```
struct FetchWithNoDeadline;

/// ```
/// # use atlas_contract::Halt;
/// # struct Refused;
/// # fn open() -> std::io::Result<()> { Ok(()) }
/// fn read() -> Result<(), Halt<Refused>> { open().map_err(|_| Halt::Refused(Refused)) }
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::Halt;
/// # struct Refused;
/// # fn open() -> std::io::Result<()> { Ok(()) }
/// fn read() -> Result<(), Halt<Refused>> { Ok(open()?) }
/// ```
struct LowerErrorHandedOnAsTheFailure;
