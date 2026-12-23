//! The shapes no type of the wire can have, as `wrong_additions.rs` shows what no operation can be:
//! each beside a twin that differs in its last line alone and compiles. A shape `#[wire(…)]` refuses
//! by reading it has no error code; one refused by its field's type has E0277.

/// ```
/// # use atlas_contract::wire;
/// #[wire(output)] struct Log { total: u32 }
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::wire;
/// #[wire(output)] struct Log { total: u64 }
/// ```
struct RawNumber;

/// ```
/// # use atlas_contract::wire;
/// # type Size = u32;
/// # type Large = u64;
/// #[wire(output)] struct Log { total: Size }
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::wire;
/// # type Size = u32;
/// # type Large = u64;
/// #[wire(output)] struct Log { total: Large }
/// ```
struct RawNumberBehindAnAlias;

/// ```
/// # use atlas_contract::wire;
/// #[wire(output)] struct Log { is_kept: Option<bool> }
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::wire;
/// #[wire(output)] struct Log { is_kept: Option<Option<bool>> }
/// ```
struct TwoWaysToSayNothing;

/// ```
/// # use atlas_contract::wire;
/// # use atlas_contract::Reading;
/// #[wire(output)] struct Load { cpu: Reading }
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::wire;
/// # use atlas_contract::Reading;
/// #[wire(output)] struct Load { cpu: Option<Reading> }
/// ```
struct NothingForCannotTell;

/// ```
/// # use atlas_contract::wire;
/// #[wire(output)] struct Log { file: String }
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::wire;
/// #[wire(output)] struct Log { file: std::path::PathBuf }
/// ```
struct PathThatLeaves;

/// ```
/// # use atlas_contract::wire;
/// #[wire(output)] struct Log { sent: std::collections::BTreeMap<String, bool> }
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::wire;
/// #[wire(output)] struct Log { sent: std::collections::HashMap<String, bool> }
/// ```
struct MapInNoOrder;

/// ```
/// # use atlas_contract::wire;
/// #[wire(output)] struct Log { row: String }
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::wire;
/// #[wire(output)] struct Log { row: serde_json::Value }
/// ```
struct AnyJson;

/// ```
/// # use atlas_contract::wire;
/// # #[wire(output)] struct Row { is_kept: bool }
/// # #[derive(serde::Serialize)] struct OwnRow { is_kept: bool }
/// #[wire(output)] struct Log { row: Row }
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::wire;
/// # #[wire(output)] struct Row { is_kept: bool }
/// # #[derive(serde::Serialize)] struct OwnRow { is_kept: bool }
/// #[wire(output)] struct Log { row: OwnRow }
/// ```
struct PartSpelledByHand;

/// ```
/// # use atlas_contract::wire;
/// #[wire(input)] struct LogInput { wants_all: bool }
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::wire;
/// #[wire(input)] struct LogInput { title: String }
/// ```
struct InputTextWithoutALimit;

/// ```
/// # use atlas_contract::wire;
/// # #[wire(input)] struct Closed { row: u32 }
/// # #[derive(serde::Deserialize)] struct Open { row: u32 }
/// #[wire(input)] struct LogInput { part: Closed }
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::wire;
/// # #[wire(input)] struct Closed { row: u32 }
/// # #[derive(serde::Deserialize)] struct Open { row: u32 }
/// #[wire(input)] struct LogInput { part: Open }
/// ```
struct OpenPartOfAnInput;

/// ```
/// # use atlas_contract::wire;
/// #[wire(output)] struct Log { note: Option<bool> }
/// ```
/// ```compile_fail
/// # use atlas_contract::wire;
/// #[wire(output)] struct Log { #[serde(skip_serializing_if = "Option::is_none")] note: Option<bool> }
/// ```
struct FieldThatIsLeftOut;

/// ```
/// # use atlas_contract::wire;
/// #[wire(output)] enum Sent { Whole { size: u32 }, Cut { left: u32 } }
/// ```
/// ```compile_fail
/// # use atlas_contract::wire;
/// #[wire(output)] #[serde(untagged)] enum Sent { Whole { size: u32 }, Cut { left: u32 } }
/// ```
struct VariantToldByItsShape;

/// ```
/// # use atlas_contract::wire;
/// #[wire(output)] enum Sent { Whole { size: u32 } }
/// ```
/// ```compile_fail
/// # use atlas_contract::wire;
/// #[wire(output)] enum Sent { Whole(u32) }
/// ```
struct VariantWithoutFieldNames;

/// ```
/// # use atlas_contract::wire;
/// # use atlas_contract::Millis;
/// #[wire(output)] struct Log { waited_ms: Millis }
/// ```
/// ```compile_fail
/// # use atlas_contract::wire;
/// # use atlas_contract::Millis;
/// #[wire(output)] struct Log { waited_ms: u32 }
/// ```
struct QuantityWithoutItsType;

/// ```
/// # use atlas_contract::wire;
/// # use atlas_contract::ByteSize;
/// #[wire(output)] struct Log { read_bytes: ByteSize }
/// ```
/// ```compile_fail
/// # use atlas_contract::wire;
/// # use atlas_contract::ByteSize;
/// #[wire(output)] struct Log { read: ByteSize }
/// ```
struct QuantityWithoutItsUnit;

/// ```
/// # use atlas_contract::wire;
/// # #[wire(output)] struct RoundId(String);
/// #[wire(output)] struct Log { round_id: RoundId }
/// ```
/// ```compile_fail
/// # use atlas_contract::wire;
/// # #[wire(output)] struct RoundId(String);
/// #[wire(output)] struct Log { round_id: String }
/// ```
struct IdAsText;

/// ```
/// # use atlas_contract::wire;
/// # #[wire(output)] struct RoundId(String);
/// #[wire(output)] struct Log { round_ids: Vec<RoundId> }
/// ```
/// ```compile_fail
/// # use atlas_contract::wire;
/// # #[wire(output)] struct RoundId(String);
/// #[wire(output)] struct Log { round_ids: Vec<String> }
/// ```
struct IdsAsTexts;

/// ```
/// # use atlas_contract::wire;
/// # use atlas_contract::Moment;
/// #[wire(output)] struct Log { sent_at: Moment }
/// ```
/// ```compile_fail
/// # use atlas_contract::wire;
/// # use atlas_contract::Moment;
/// #[wire(output)] struct Log { sent_at: String }
/// ```
struct MomentAsText;

/// ```
/// # use atlas_contract::wire;
/// #[wire(output)] #[derive(Debug)] struct Log { total: u32 }
/// ```
/// ```compile_fail
/// # use atlas_contract::wire;
/// #[wire(output)] #[derive(serde::Deserialize)] struct Log { total: u32 }
/// ```
struct DeriveBesideTheAttribute;

/// ```
/// # use atlas_contract::wire;
/// #[wire(input)] enum Asked { All {}, One { row: u32 } }
/// ```
/// ```compile_fail
/// # use atlas_contract::wire;
/// #[wire(input)] enum Asked { All, One { row: u32 } }
/// ```
struct VariantOpenBesideItsTag;

/// ```
/// # use atlas_contract::wire;
/// # #[wire(output)] enum Asked { Whole { row: u32 }, Cut {} }
/// # #[wire(output)] enum Unsure { Whole { row: u32 }, Unknown }
/// # #[wire(output)] enum Missing { Here, Absent }
/// #[wire(output)] struct Log { asked: Option<Asked> }
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::wire;
/// # #[wire(output)] enum Asked { Whole { row: u32 }, Cut {} }
/// # #[wire(output)] enum Unsure { Whole { row: u32 }, Unknown }
/// # #[wire(output)] enum Missing { Here, Absent }
/// #[wire(output)] struct Log { asked: Option<Unsure> }
/// ```
struct NothingBesideUnknown;

/// ```
/// # use atlas_contract::wire;
/// # #[wire(output)] enum Asked { Whole { row: u32 }, Cut {} }
/// # #[wire(output)] enum Unsure { Whole { row: u32 }, Unknown }
/// # #[wire(output)] enum Missing { Here, Absent }
/// #[wire(output)] struct Log { asked: Option<Asked> }
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::wire;
/// # #[wire(output)] enum Asked { Whole { row: u32 }, Cut {} }
/// # #[wire(output)] enum Unsure { Whole { row: u32 }, Unknown }
/// # #[wire(output)] enum Missing { Here, Absent }
/// #[wire(output)] struct Log { asked: Option<Missing> }
/// ```
struct NothingBesideAbsent;

/// ```
/// # use atlas_contract::wire;
/// #[wire(output)] struct Log { size: u32 }
/// ```
/// ```compile_fail
/// # use atlas_contract::wire;
/// #[wire(output)] struct Log { #[ts(type = "string")] size: u32 }
/// ```
struct PageTypeWrittenByHand;
