use atlas_contract::{Definite, PageType, WireOutput};
use serde::{Deserialize, Serialize};

use super::json::Json;

/// An error an agent answered, whole: programs put their own words and codes in it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, PageType)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs", type = "unknown")]
pub struct RpcError(pub(super) Json);

impl WireOutput for RpcError {}
impl Definite for RpcError {}

impl RpcError {
    pub const METHOD_NOT_FOUND: i64 = -32601;

    pub const fn json(&self) -> &Json {
        &self.0
    }

    pub fn code(&self) -> Option<i64> {
        #[derive(Deserialize)]
        struct Code {
            code: i64,
        }
        self.0.read_object().map(|Code { code }| code)
    }
}
