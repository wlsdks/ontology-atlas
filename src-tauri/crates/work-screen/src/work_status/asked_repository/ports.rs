use atlas_contract::{Definite, PageType, WireInput};
use serde::Deserialize;

/// More than one server listens on.
const MOST_PORTS: usize = 256;

/// The ports of one server, ascending, as the row of that server shows them.
#[derive(Deserialize, PageType)]
#[serde(try_from = "Vec<u16>")]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
pub(crate) struct AskedPorts(Vec<u16>);

impl AskedPorts {
    pub(in crate::work_status) fn as_slice(&self) -> &[u16] {
        &self.0
    }
}

impl TryFrom<Vec<u16>> for AskedPorts {
    type Error = String;

    fn try_from(ports: Vec<u16>) -> Result<Self, String> {
        if ports.len() > MOST_PORTS {
            return Err(format!("more than {MOST_PORTS} ports"));
        }
        Ok(Self(ports))
    }
}

impl WireInput for AskedPorts {}
impl Definite for AskedPorts {}
